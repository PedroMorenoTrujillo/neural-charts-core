import {choice, color, fail, number, record, text, type RecordValue} from '../internal/data/validation.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import type {PlanGanttConnectorOptions, PlanGanttDependency, PlanGanttFrame, PlanGanttResource, PlanGanttResult, PlanGanttRows, PlanGanttSpec, PlanGanttTaskSummary} from '../public/gantt-plan-types.js';
import type {PlanBar, PlanCommand, PlanOptions} from '../public/plan-types.js';
import type {PlanTemporalAxis} from '../public/temporal-plan-types.js';
import {planningFailure} from './diagnostics.js';
import {ganttConnectorOptions, ganttDependency, ganttPredecessor, type GanttAnchor} from './gantt-connector.js';
import {freezePlan, isReusablePlanArray} from './input.js';
import {optionalBoolean, parseTemporalAxis, temporalOptions, temporalProjection, temporalValue} from './temporal-axis.js';
import {hitRectangle, rectangleCommands} from './xrange.js';

const MAX_DEPENDENCIES_PER_TASK = 64;
const ROW_GAP_RATIO = .16;
const SERIES_ID = 'tasks';
const SERIES_IDS = new Set([SERIES_ID]);
const TASK_FIELDS = new Set(['id', 'label', 'parentId', 'resourceId', 'collapsed', 'dependencies', 'start', 'end', 'completed', 'milestone', 'summary']);
const NO_DEPENDENCIES: readonly string[] = Object.freeze([]);
const preparedSchedules = new WeakMap<object, Map<PlanTemporalAxis['type'], PreparedSchedule>>();

type Task = Omit<PlanGanttTaskSummary, 'depth' | 'hasChildren' | 'collapsed' | 'visible' | 'start' | 'end' | 'missing'> & {
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  visible: boolean;
  start: number | null;
  end: number | null;
  missing: boolean;
};

interface PreparedSchedule {
  readonly tasks: readonly PlanGanttTaskSummary[];
  readonly rows: readonly PlanGanttTaskSummary[];
  readonly extent: readonly number[];
  readonly dependencyCount: number;
  readonly connectorOverrides: ReadonlyMap<string, ReadonlyMap<string, PlanGanttConnectorOptions>>;
  readonly hasResources: boolean;
  resourceLayout?: ResourceLayout;
  hiddenTasks?: readonly PlanGanttTaskSummary[];
}

// planChart has already detached and checked the structure of the input.
// These checks enforce the Gantt schema without copying its arrays and records again.
function taskArray(value: unknown, cap: number, path: string): readonly unknown[] {
  if (!Array.isArray(value)) fail(path);
  if (value.length > cap) fail(path, 'RESOURCE_LIMIT');
  return value;
}

function taskRecord(value: unknown, path: string): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path);
  const task = value as RecordValue;
  for (const key of Object.keys(task)) if (!TASK_FIELDS.has(key)) fail(path + '.' + key);
  if (!Object.hasOwn(task, 'id')) fail(path + '.id');
  if (!Object.hasOwn(task, 'label')) fail(path + '.label');
  if (!Object.hasOwn(task, 'start') && task.summary === undefined) fail(path + '.start');
  return task;
}

function prepareSchedule(input: unknown, axis: PlanTemporalAxis, limit: number): PreparedSchedule {
  const cached = Array.isArray(input) ? preparedSchedules.get(input)?.get(axis.type) : undefined;
  if (cached) {
    if (cached.tasks.length > limit || cached.dependencyCount > limit * 4) fail('spec.tasks', 'RESOURCE_LIMIT');
    return cached;
  }
  const source = taskArray(input, limit, 'spec.tasks');
  const ids = new Map<string, number>();
  const tasks: Task[] = [];
  const connectorOverrides = new Map<string, ReadonlyMap<string, PlanGanttConnectorOptions>>();
  const dependencyLimit = limit * 4;
  let min = Infinity, max = -Infinity;
  let dependencyCount = 0;
  let hasResources = false;
  let deriveDates = false;
  for (let index = 0; index < source.length; index++) {
    const path = `spec.tasks[${index}]`;
    const raw = taskRecord(source[index], path);
    const id = text(raw.id, path + '.id', 256);
    if (ids.has(id)) fail(path + '.id', 'DUPLICATE_ID');
    const milestone = optionalBoolean(raw.milestone, path + '.milestone') ?? false;
    const summary = raw.summary === undefined ? undefined : choice(raw.summary, ['children'], path + '.summary');
    if (summary && (milestone || raw.start !== undefined || raw.end !== undefined)) fail(path, 'GANTT_SUMMARY_HAS_INTERVAL');
    deriveDates ||= summary !== undefined;
    if (milestone && (raw.completed !== undefined || (raw.end !== undefined && raw.end !== null))) fail(path, 'MILESTONE_HAS_INTERVAL');
    const start = summary ? null : temporalValue(raw.start, axis, path + '.start');
    const end = summary || milestone ? null : temporalValue(raw.end, axis, path + '.end');
    if (start !== null && end !== null) {
      if (end < start) fail(path + '.end', 'REVERSED_INTERVAL');
      if (!Number.isFinite(end - start)) fail(path, 'UNREPRESENTABLE_DURATION');
    }
    if (start !== null && (milestone || end !== null)) {
      min = Math.min(min, start);
      max = Math.max(max, end ?? start);
    }
    const predecessors = raw.dependencies === undefined ? NO_DEPENDENCIES :
      taskArray(raw.dependencies, MAX_DEPENDENCIES_PER_TASK, path + '.dependencies');
    const dependencies = predecessors.length ? parseDependencies(predecessors, path, id, connectorOverrides) : NO_DEPENDENCIES;
    dependencyCount += predecessors.length;
    if (dependencyCount > dependencyLimit) fail(path + '.dependencies', 'RESOURCE_LIMIT');
    if (dependencies.length > 1 && new Set(dependencies).size !== dependencies.length) fail(path + '.dependencies', 'DUPLICATE_ID');
    const completed = raw.completed === undefined || raw.completed === null ? raw.completed : number(raw.completed, path + '.completed', 0, 1);
    const label = text(raw.label, path + '.label', 256, true);
    const collapsed = optionalBoolean(raw.collapsed, path + '.collapsed') ?? false;
    const parentId = raw.parentId === undefined ? undefined : text(raw.parentId, path + '.parentId', 256);
    const resourceId = raw.resourceId === undefined ? undefined : text(raw.resourceId, path + '.resourceId', 256);
    hasResources ||= resourceId !== undefined;
    ids.set(id, index);
    tasks.push({id, label, depth: -1, hasChildren: false, collapsed, visible: true, milestone, start, end, dependencies,
      missing: start === null || (!milestone && end === null),
      ...(parentId === undefined ? {} : {parentId}), ...(completed === undefined ? {} : {completed}),
      ...(resourceId === undefined ? {} : {resourceId}), ...(summary ? {dateSource: summary} : {})});
  }
  const parents = resolveLinks(tasks, ids);
  if (dependencyCount) checkDependencies(tasks, ids);
  const {summaries, rows} = summarize(tasks, parents, deriveDates ? ids : undefined);
  const schedule: PreparedSchedule = {
    tasks: summaries, rows, extent: min === Infinity ? [] : [min, max], dependencyCount, connectorOverrides, hasResources,
  };
  if (isReusablePlanArray(source)) {
    const modes = preparedSchedules.get(source) ?? new Map();
    modes.set(axis.type, schedule);
    preparedSchedules.set(source, modes);
  }
  return schedule;
}

function parseDependencies(
  values: readonly unknown[], path: string, toId: string, overrides: Map<string, ReadonlyMap<string, PlanGanttConnectorOptions>>,
): readonly string[] {
  let ids: string[] | undefined;
  let styles: Map<string, PlanGanttConnectorOptions> | undefined;
  for (let i = 0; i < values.length; i++) {
    const entry = values[i], field = `${path}.dependencies[${i}]`;
    if (typeof entry === 'string') {
      const id = text(entry, field, 256);
      ids?.push(id);
    } else {
      const {from, ...style} = ganttPredecessor(entry, field);
      ids ??= values.slice(0, i) as string[];
      ids.push(from);
      (styles ??= new Map()).set(from, style);
    }
  }
  if (styles) overrides.set(toId, styles);
  return Object.freeze(ids ?? values as readonly string[]);
}

function resolveLinks(tasks: readonly Task[], ids: ReadonlyMap<string, number>): Int32Array | undefined {
  const root = tasks.length;
  let parents: Int32Array | undefined;
  for (let i = 0; i < root; i++) {
    const {parentId, dependencies} = tasks[i]!;
    if (parentId !== undefined) {
      const parent = ids.get(parentId);
      if (parent === undefined) fail(`spec.tasks[${i}].parentId`, 'UNKNOWN_TASK');
      parents ??= new Int32Array(root).fill(root);
      parents[i] = parent;
    }
    for (let j = 0; j < dependencies.length; j++) {
      if (!ids.has(dependencies[j]!)) fail(`spec.tasks[${i}].dependencies[${j}]`, 'UNKNOWN_TASK');
    }
  }
  return parents;
}

function checkDependencies(tasks: readonly Task[], ids: ReadonlyMap<string, number>): void {
  const active = 1, complete = 2;
  const state = new Uint8Array(tasks.length);
  const visitedPredecessors = new Uint8Array(tasks.length);
  const stack: number[] = [];
  for (let i = 0; i < tasks.length; i++) {
    if (state[i]) continue;
    state[i] = active;
    stack.push(i);
    while (stack.length) {
      const current = stack[stack.length - 1]!;
      const dependencies = tasks[current]!.dependencies;
      const visited = visitedPredecessors[current]!;
      if (visited === dependencies.length) {
        state[current] = complete;
        stack.pop();
        continue;
      }
      visitedPredecessors[current] = visited + 1;
      const predecessor = ids.get(dependencies[visited]!)!;
      if (state[predecessor] === active) fail(`spec.tasks[${current}].dependencies`, 'CYCLIC_TASK_DEPENDENCIES');
      if (!state[predecessor]) {
        state[predecessor] = active;
        stack.push(predecessor);
      }
    }
  }
}

function summarize(tasks: Task[], parents: Int32Array | undefined, idsForDates?: ReadonlyMap<string, number>) {
  if (!parents) {
    for (const [index, task] of tasks.entries()) {
      if (task.dateSource) fail(`spec.tasks[${index}].summary`, 'GANTT_SUMMARY_WITHOUT_CHILDREN');
      task.depth = 0;
      task.collapsed = false;
      Object.freeze(task);
    }
    const ordered = Object.freeze(tasks);
    return {summaries: ordered, rows: ordered};
  }

  const root = tasks.length;
  const firstChild = new Int32Array(root + 1).fill(-1);
  const nextSibling = new Int32Array(root);
  // Prepending in reverse source order preserves the input order of siblings.
  for (let i = root - 1; i >= 0; i--) {
    const parent = parents[i]!;
    nextSibling[i] = firstChild[parent]!;
    firstChild[parent] = i;
  }
  const summaries: Task[] = [];
  let visibleRows: PlanGanttTaskSummary[] | undefined;
  let index = firstChild[root]!;
  while (index >= 0) {
    const task = tasks[index]!;
    const parent = tasks[parents[index]!];
    const child = firstChild[index]!;
    task.depth = parent ? parent.depth + 1 : 0;
    task.visible = parent ? parent.visible && !parent.collapsed : true;
    task.hasChildren = child >= 0;
    task.collapsed &&= task.hasChildren;
    if (!task.visible) visibleRows ??= summaries.slice();
    else visibleRows?.push(task);
    if (!idsForDates) Object.freeze(task);
    summaries.push(task);
    if (child >= 0) {
      index = child;
      continue;
    }
    // Climb to the nearest unfinished sibling. Each edge is climbed at most once.
    while (nextSibling[index] === -1 && parents[index] !== root) index = parents[index]!;
    index = nextSibling[index]!;
  }
  if (summaries.length !== root) {
    const unvisited = tasks.findIndex(task => task.depth === -1);
    fail(`spec.tasks[${unvisited}].parentId`, 'CYCLIC_TASK_HIERARCHY');
  }
  if (idsForDates) deriveParentDates(summaries, parents, idsForDates);
  const ordered = Object.freeze(summaries);
  return {summaries: ordered, rows: visibleRows ? Object.freeze(visibleRows) : ordered};
}

function deriveParentDates(summaries: readonly Task[], parents: Int32Array, ids: ReadonlyMap<string, number>): void {
  const low = new Float64Array(summaries.length).fill(Infinity);
  const high = new Float64Array(summaries.length).fill(-Infinity);
  for (let i = summaries.length - 1; i >= 0; i--) {
    const task = summaries[i]!, index = ids.get(task.id)!;
    if (task.dateSource) {
      if (!task.hasChildren) fail(`spec.tasks[${index}].summary`, 'GANTT_SUMMARY_WITHOUT_CHILDREN');
      if (low[index] !== Infinity) {
        const start = low[index]!, end = high[index]!;
        if (!Number.isFinite(end - start)) fail(`spec.tasks[${index}].summary`, 'UNREPRESENTABLE_DURATION');
        task.start = start;
        task.end = end;
        task.missing = false;
      }
    }
    const parent = parents[index]!;
    if (parent < summaries.length) {
      low[parent] = Math.min(low[parent]!, low[index]!, task.missing ? Infinity : task.start!);
      high[parent] = Math.max(high[parent]!, high[index]!, task.missing ? -Infinity : task.end ?? task.start!);
    }
    Object.freeze(task);
  }
}

function hiddenTasks(schedule: PreparedSchedule): readonly PlanGanttTaskSummary[] {
  return schedule.hiddenTasks ??= Object.freeze(schedule.tasks.map(task =>
    task.visible ? Object.freeze({...task, visible: false}) : task));
}

interface ResourceIntervals {
  readonly byStart: Uint32Array;
  readonly latestEnd: Float64Array;
  readonly leaf: number;
}
type ResourceRow = PlanGanttResource & {
  readonly tasks: PlanGanttTaskSummary[];
  ordered: boolean;
  intervals?: ResourceIntervals;
};
type ResourceLayout = Readonly<{rows: readonly ResourceRow[]; unassigned?: string}>;
const endOf = (task: PlanGanttTaskSummary) => task.end ?? task.start!;

function resourceLayout(input: unknown, schedule: PreparedSchedule, limit: number): ResourceLayout {
  if (input === undefined && schedule.hasResources) fail('spec.resources', 'GANTT_RESOURCES_REQUIRED');
  const data = input === undefined ? [] : taskArray(input, limit, 'spec.resources');
  const resources = new Map<string, ResourceRow>();
  for (const [index, item] of data.entries()) {
    const path = `spec.resources[${index}]`;
    const raw = record(item, ['id', 'label'], ['id', 'label'], path);
    const id = text(raw.id, path + '.id', 256);
    if (resources.has(id)) fail(path + '.id', 'DUPLICATE_ID');
    resources.set(id, {id, label: text(raw.label, path + '.label', 256, true), tasks: [], ordered: true});
  }
  const rows = [...resources.values()];
  const cached = schedule.resourceLayout;
  if (cached?.rows.length === rows.length &&
      rows.every((row, i) => row.id === cached.rows[i]!.id && row.label === cached.rows[i]!.label)) return cached;
  let unassigned: string | undefined;
  for (const task of schedule.tasks) {
    if (task.resourceId === undefined) {
      unassigned ??= task.id;
      continue;
    }
    const entry = resources.get(task.resourceId);
    if (!entry) fail('spec.tasks', 'UNKNOWN_GANTT_RESOURCE');
    if (task.visible && !task.missing) {
      const previous = entry.tasks.at(-1);
      if (previous && entry.ordered && (task.start! < previous.start! || endOf(task) < endOf(previous))) entry.ordered = false;
      entry.tasks.push(task);
    }
  }
  const layout = {rows, ...(unassigned === undefined ? {} : {unassigned})};
  schedule.resourceLayout = layout;
  return layout;
}

function firstVisibleResourceTask(row: ResourceRow, start: number): number {
  // A monotonic end index can seek past expired tasks without changing their
  // input order, which also defines the paint and hit order for overlaps.
  if (!row.ordered) return 0;
  let low = 0, high = row.tasks.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (endOf(row.tasks[mid]!) < start) low = mid + 1;
    else high = mid;
  }
  return low;
}

function resourceIntervals(tasks: readonly PlanGanttTaskSummary[]): ResourceIntervals {
  const byStart = Uint32Array.from(tasks, (_, index) => index);
  byStart.sort((a, b) => tasks[a]!.start! - tasks[b]!.start!);
  const leaf = 2 ** Math.ceil(Math.log2(tasks.length));
  const latestEnd = new Float64Array(leaf * 2);
  for (let i = 0; i < leaf; i++) latestEnd[leaf + i] = i < byStart.length ? endOf(tasks[byStart[i]!]!) : -Infinity;
  for (let i = leaf - 1; i > 0; i--) latestEnd[i] = Math.max(latestEnd[i * 2]!, latestEnd[i * 2 + 1]!);
  return {byStart, latestEnd, leaf};
}

function visibleUnorderedTasks(row: ResourceRow, min: number, max: number): readonly number[] {
  const {byStart, latestEnd, leaf} = row.intervals ??= resourceIntervals(row.tasks);
  const matches: number[] = [];
  function collect(node: number, first: number, span: number): void {
    if (first >= byStart.length || latestEnd[node]! < min || row.tasks[byStart[first]!]!.start! > max) return;
    if (span === 1) {
      matches.push(byStart[first]!);
      return;
    }
    const half = span / 2;
    collect(node * 2, first, half);
    collect(node * 2 + 1, first + half, half);
  }
  collect(1, 0, leaf);
  // Painting, hit priority and keyboard order follow the original task order.
  return matches.sort((a, b) => a - b);
}

type Anchors = Readonly<{start?: GanttAnchor; finish?: GanttAnchor}>;

const transposePoint = ({x, y}: GanttAnchor): GanttAnchor => ({x: y, y: x});
const transposeBox = ({x, y, width, height}: Readonly<{x: number; y: number; width: number; height: number}>) =>
  ({x: y, y: x, width: height, height: width});

function transposeCommand(command: PlanCommand): PlanCommand {
  if (command.type === 'Z') return command;
  const anchor = transposePoint(command);
  if (command.type === 'Q') return {...command, ...anchor, cx: command.cy, cy: command.cx};
  if (command.type === 'A') return {...command, ...anchor, sweep: command.sweep === 0 ? 1 : 0};
  return {...command, ...anchor};
}

/** Plan explicit task dates, hierarchy visibility, milestones and finish-to-start links. */
export function planGantt(input: PlanGanttSpec, inputOptions: PlanOptions, taskLimit: number): PlanGanttResult {
  try {
    const spec = record(input, ['family', 'title', 'description', 'axes', 'tasks', 'resources', 'color'], ['family', 'title', 'axes', 'tasks'], 'spec');
    const axes = record(spec.axes, ['x'], ['x'], 'spec.axes');
    const axis = parseTemporalAxis(axes.x, 'spec.axes.x');
    const title = text(spec.title, 'spec.title', 512, true);
    const description = spec.description === undefined ? '' : text(spec.description, 'spec.description', 2048, true);
    const paint = spec.color === undefined ? defaultPalette('light', false).series[0]! : color(spec.color, 'spec.color');
    const {gantt, capacity: _capacity, ...temporal} = inputOptions;
    const options = temporalOptions(temporal, axis, SERIES_IDS);
    const layout = record(gantt === undefined ? {} : gantt, ['firstRow', 'rowHeight', 'barHeightRatio', 'groupBy', 'connectors', 'orientation'], [], 'options.gantt');
    const connectors = layout.connectors === undefined ? undefined : ganttConnectorOptions(layout.connectors, 'options.gantt.connectors');
    const vertical = layout.orientation !== undefined && choice(layout.orientation, ['horizontal', 'vertical'], 'options.gantt.orientation') === 'vertical';
    const rowHeight = layout.rowHeight === undefined ? 24 : number(layout.rowHeight, 'options.gantt.rowHeight', 16, 96);
    const rawBarHeight = layout.barHeightRatio;
    const barHeightRatio = rawBarHeight === 'auto' ? 1 : rawBarHeight === undefined ? undefined
      : number(rawBarHeight, 'options.gantt.barHeightRatio', .1, 1);
    const requested = layout.firstRow === undefined ? 0 : number(layout.firstRow, 'options.gantt.firstRow', 0, 100000);
    if (!Number.isInteger(requested)) fail('options.gantt.firstRow', 'BAD_ROW_INDEX');
    const schedule = prepareSchedule(spec.tasks, axis, taskLimit);
    const groupBy = layout.groupBy === undefined ? (spec.resources === undefined ? 'task' : 'resource') :
      choice(layout.groupBy, ['task', 'resource'], 'options.gantt.groupBy');
    const resources = spec.resources !== undefined || schedule.hasResources || groupBy === 'resource'
      ? resourceLayout(spec.resources, schedule, taskLimit) : undefined;
    if (groupBy === 'resource' && resources?.unassigned !== undefined)
      fail('spec.tasks', 'GANTT_RESOURCE_ASSIGNMENT_REQUIRED');
    const resourceRows = groupBy === 'resource' ? resources!.rows : undefined;
    const hidden = options.hidden.has(SERIES_ID);
    const ganttTasks = hidden ? hiddenTasks(schedule) : schedule.tasks;
    // Row-label space belongs to the host, outside the logical time plot.
    const plot = {x: 8, y: 18, width: (vertical ? options.height : options.width) - 20,
      height: (vertical ? options.width : options.height) - 62};
    const total = hidden ? 0 : resourceRows?.length ?? schedule.rows.length;
    const count = gantt === undefined && total <= 256 ? total
      : Math.min(total, Math.max(1, Math.floor(plot.height / rowHeight)));
    const first = Math.min(requested, total - count);
    const ganttRows: PlanGanttRows = {first, count, total, rowHeight,
      ...(resourceRows ? {groupBy: 'resource'} : {}), ...(vertical ? {orientation: 'vertical'} : {})};
    const projection = temporalProjection(axis, schedule.extent, [], false, plot, options);
    // Rows are already distinct and strictly ordered. Their centers are an
    // evenly spaced band scale with half a step of padding on each edge.
    const rowSpan = plot.y + plot.height - plot.y;
    const rowSize = count ? rowSpan / count : 0;
    const bandWidth = barHeightRatio === undefined ? rowSize * (1 - ROW_GAP_RATIO) : rowSize;
    const height = barHeightRatio === undefined ? Math.min(32, bandWidth * .8) : rowSize * barHeightRatio;

    const observations: PlanGanttFrame['observations'][number][] = [];
    const commands: PlanCommand[] = [], nodeCommands: PlanCommand[] = [], bars: PlanBar[] = [];
    const anchors = schedule.dependencyCount && count ? new Map<string, Anchors>() : undefined;
    const direction = axis.reversed ? -1 : 1;
    const [min, max] = projection.domain;
    const [dataStart, dataEnd] = schedule.extent;
    const narrowWindow = dataStart !== undefined && dataEnd !== undefined && (max - min) * 2 < dataEnd - dataStart;
    const inside = (value: number) => value >= min && value <= max;
    const clipX = (x: number) => Math.max(plot.x, Math.min(plot.x + plot.width, x));
    const yLabels: {id: string; y: number; label: string}[] = [];
    const projectTask = (task: PlanGanttTaskSummary, row: Readonly<{id: string; label: string}>, y: number): void => {
      if (task.missing) return;
      const start = task.start!, end = task.milestone ? start : task.end!;
      if (end < min || start > max) return;
      const x0 = projection.map(Math.max(min, start))!, x1 = projection.map(Math.min(max, end))!;
      const low = Math.min(x0, x1), high = Math.max(x0, x1), x = low / 2 + high / 2;
      const top = y - height / 2, bottom = y + height / 2;
      const extent = task.milestone ? Math.min(8, height / 2) : 0;
      if (task.milestone) {
        nodeCommands.push({type: 'M', x, y: y - extent}, {type: 'L', x: clipX(x + extent), y},
          {type: 'L', x, y: y + extent}, {type: 'L', x: clipX(x - extent), y}, {type: 'Z'});
      } else {
        const lineLeft = start === end ? clipX(x - 1) : low;
        const lineRight = start === end ? clipX(x + 1) : high;
        commands.push(...rectangleCommands(lineLeft, top, lineRight, bottom));
        if (task.completed === undefined) bars.push({pointId: task.id, x: lineLeft, y: top, width: lineRight - lineLeft, height});
        else if (task.completed !== null && task.completed > 0) {
          const progressEnd = task.completed === 1 ? end : start + (end - start) * task.completed;
          if (progressEnd > min) {
            const progress = projection.map(Math.min(max, progressEnd))!;
            bars.push({pointId: task.id, x: Math.min(x0, progress), y: top, width: Math.abs(progress - x0), height});
          }
        }
      }
      if (anchors) {
        const entry: Anchors = {
          ...(task.dependencies.length && inside(start) ? {start: {x: clipX(x0 - extent * direction), y}} : {}),
          ...(inside(end) ? {finish: {x: clipX(x1 + extent * direction), y}} : {}),
        };
        if (entry.start || entry.finish) anchors.set(task.id, entry);
      }
      const hit = hitRectangle(clipX(low - extent), top, clipX(high + extent), bottom, {...plot, y: y - bandWidth / 2, height: bandWidth});
      observations.push({id: {seriesId: SERIES_ID, pointId: task.id}, label: task.label, seriesName: title, value: end - start,
        ...(vertical ? transposePoint({x, y}) : {x, y}), xValue: start, color: paint, gantt: task,
        hit: vertical ? {type: 'polygon', vertices: hit.vertices.map(transposePoint)} : hit,
        interval: {type: axis.type, rowId: row.id, rowLabel: row.label, start, end, duration: end - start,
          ...(task.completed === undefined ? {} : {completed: task.completed})}});
    };
    for (let row = 0; row < count; row++) {
      const index = first + row;
      const y = plot.y + rowSpan * ((row + .5) / count);
      const resource = resourceRows?.[index];
      const label = resource ?? schedule.rows[index]!;
      yLabels.push({id: label.id, y, label: label.label});
      if (resource) {
        if (!resource.ordered && narrowWindow && resource.tasks.length >= 512) {
          for (const i of visibleUnorderedTasks(resource, min, max)) projectTask(resource.tasks[i]!, resource, y);
        } else {
          for (let i = firstVisibleResourceTask(resource, min); i < resource.tasks.length; i++) {
            const task = resource.tasks[i]!;
            if (resource.ordered && task.start! > max) break;
            projectTask(task, resource, y);
          }
        }
      } else projectTask(schedule.rows[index]!, label, y);
    }
    const ganttDependencies: PlanGanttDependency[] = [];
    if (anchors) {
      for (const {gantt: task} of observations) {
        const to = anchors.get(task.id)?.start;
        if (!to) continue;
        const overrides = schedule.connectorOverrides.get(task.id);
        for (const fromId of task.dependencies) {
          const from = anchors.get(fromId)?.finish;
          if (!from) continue;
          const custom = overrides?.get(fromId);
          const link = ganttDependency(fromId, task.id, from, to, direction, plot, custom ? {...connectors, ...custom} : connectors);
          ganttDependencies.push(vertical ? {...link, commands: link.commands.map(transposeCommand)} : link);
        }
      }
    }
    const viewport = projection.viewport;
    const result: PlanGanttFrame = {schema: 'nc-plan/1', family: 'gantt', title, description,
      unit: axis.type === 'time' ? 'ms' : axis.unit ?? '', width: options.width, height: options.height,
      legend: [], series: count ? [{id: SERIES_ID, name: title, color: paint,
        commands: vertical ? commands.map(transposeCommand) : commands,
        bars: vertical ? bars.map(bar => ({...bar, ...transposeBox(bar)})) : bars,
        nodeCommands: vertical ? nodeCommands.map(transposeCommand) : nodeCommands,
      }] : [],
      observations, ganttTasks, ganttRows, ganttDependencies,
      labels: vertical ? yLabels.map(row => ({x: row.y, label: row.label})) : projection.labels,
      ...(vertical ? {} : {yLabels}),
      grid: vertical ? projection.labels.map(({x, ...tick}) => ({y: x, ...tick})) : yLabels.map(row => ({y: row.y, label: ''})),
      references: vertical ? projection.references.map(reference => reference.status === 'visible' ? {
        ...reference, line: {x1: reference.line.y1, x2: reference.line.y2, y1: reference.line.x1, y2: reference.line.x2},
      } : reference) : projection.references,
      ...(viewport === undefined ? {} : {viewport: vertical ? {...viewport, plot: transposeBox(plot)} : viewport})};
    return freezePlan({status: observations.length ? 'ok' : 'empty', frame: result});
  } catch (error) {
    return planningFailure(error);
  }
}
