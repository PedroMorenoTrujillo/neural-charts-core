import {color, fail, number, record, text, type RecordValue} from '../internal/data/validation.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import type {Plot} from '../internal/layout/frame.js';
import type {PlanGanttDependency, PlanGanttFrame, PlanGanttResult, PlanGanttSpec, PlanGanttTaskSummary} from '../public/gantt-plan-types.js';
import type {PlanBar, PlanCommand, PlanOptions} from '../public/plan-types.js';
import type {PlanTemporalAxis} from '../public/temporal-plan-types.js';
import {planningFailure} from './diagnostics.js';
import {freezePlan, isReusablePlanArray} from './input.js';
import {optionalBoolean, parseTemporalAxis, temporalOptions, temporalProjection, temporalValue} from './temporal-axis.js';
import {hitRectangle, rectangleCommands} from './xrange.js';

const MAX_DEPENDENCIES_PER_TASK = 64;
const ROW_GAP_RATIO = .16;
const SERIES_ID = 'tasks';
const SERIES_IDS = new Set([SERIES_ID]);
const TASK_FIELDS = new Set(['id', 'label', 'parentId', 'collapsed', 'dependencies', 'start', 'end', 'completed', 'milestone']);
const NO_DEPENDENCIES: readonly string[] = Object.freeze([]);
const preparedSchedules = new WeakMap<object, Map<PlanTemporalAxis['type'], PreparedSchedule>>();

type Task = Omit<PlanGanttTaskSummary, 'depth' | 'hasChildren' | 'collapsed' | 'visible'> & {
  depth: number;
  hasChildren: boolean;
  collapsed: boolean;
  visible: boolean;
};

interface PreparedSchedule {
  readonly tasks: readonly PlanGanttTaskSummary[];
  readonly rows: readonly PlanGanttTaskSummary[];
  readonly extent: readonly number[];
  readonly dependencyCount: number;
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
  if (!Object.hasOwn(task, 'start')) fail(path + '.start');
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
  const dependencyLimit = limit * 4;
  let min = Infinity, max = -Infinity;
  let dependencyCount = 0;
  for (let index = 0; index < source.length; index++) {
    const path = `spec.tasks[${index}]`;
    const raw = taskRecord(source[index], path);
    const id = text(raw.id, path + '.id', 256);
    if (ids.has(id)) fail(path + '.id', 'DUPLICATE_ID');
    const milestone = optionalBoolean(raw.milestone, path + '.milestone') ?? false;
    if (milestone && (raw.completed !== undefined || (raw.end !== undefined && raw.end !== null))) fail(path, 'MILESTONE_HAS_INTERVAL');
    const start = temporalValue(raw.start, axis, path + '.start');
    const end = milestone ? null : temporalValue(raw.end, axis, path + '.end');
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
    const dependencies = predecessors.length ? parseDependencies(predecessors, path) : NO_DEPENDENCIES;
    dependencyCount += predecessors.length;
    if (dependencyCount > dependencyLimit) fail(path + '.dependencies', 'RESOURCE_LIMIT');
    if (dependencies.length > 1 && new Set(dependencies).size !== dependencies.length) fail(path + '.dependencies', 'DUPLICATE_ID');
    const completed = raw.completed === undefined || raw.completed === null ? raw.completed : number(raw.completed, path + '.completed', 0, 1);
    const label = text(raw.label, path + '.label', 256, true);
    const collapsed = optionalBoolean(raw.collapsed, path + '.collapsed') ?? false;
    const parentId = raw.parentId === undefined ? undefined : text(raw.parentId, path + '.parentId', 256);
    ids.set(id, index);
    tasks.push({id, label, depth: -1, hasChildren: false, collapsed, visible: true, milestone, start, end, dependencies,
      missing: start === null || (!milestone && end === null),
      ...(parentId === undefined ? {} : {parentId}), ...(completed === undefined ? {} : {completed})});
  }
  const parents = resolveLinks(tasks, ids);
  if (dependencyCount) checkDependencies(tasks, ids);
  const {summaries, rows} = summarize(tasks, parents);
  const schedule: PreparedSchedule = {
    tasks: summaries, rows, extent: min === Infinity ? [] : [min, max], dependencyCount,
  };
  if (isReusablePlanArray(source)) {
    const modes = preparedSchedules.get(source) ?? new Map();
    modes.set(axis.type, schedule);
    preparedSchedules.set(source, modes);
  }
  return schedule;
}

function parseDependencies(values: readonly unknown[], path: string): readonly string[] {
  for (let i = 0; i < values.length; i++) text(values[i], `${path}.dependencies[${i}]`, 256);
  return Object.freeze(values as readonly string[]);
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

function summarize(tasks: Task[], parents: Int32Array | undefined) {
  if (!parents) {
    for (const task of tasks) {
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
  const summaries: PlanGanttTaskSummary[] = [];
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
    summaries.push(Object.freeze(task));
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
  const ordered = Object.freeze(summaries);
  return {summaries: ordered, rows: visibleRows ? Object.freeze(visibleRows) : ordered};
}

function hiddenTasks(schedule: PreparedSchedule): readonly PlanGanttTaskSummary[] {
  return schedule.hiddenTasks ??= Object.freeze(schedule.tasks.map(task =>
    task.visible ? Object.freeze({...task, visible: false}) : task));
}

type XY = Readonly<{x: number; y: number}>;
type Anchors = Readonly<{start?: XY; finish?: XY}>;

function routeDependency(from: XY, to: XY, direction: number, plot: Plot): readonly PlanCommand[] {
  const clampX = (x: number) => Math.max(plot.x, Math.min(plot.x + plot.width, x));
  const clampY = (y: number) => Math.max(plot.y, Math.min(plot.y + plot.height, y));
  const approach = clampX(to.x - direction * 8);
  const forward = direction * (to.x - from.x) >= 16;
  const bend = forward ? from.x / 2 + to.x / 2 : clampX(from.x + direction * 8);
  const middle = from.y / 2 + to.y / 2;
  const elbows: XY[] = forward
    ? [{x: bend, y: from.y}, {x: bend, y: to.y}]
    : [{x: bend, y: from.y}, {x: bend, y: middle}, {x: approach, y: middle}, {x: approach, y: to.y}];
  const tip = clampX(to.x - direction * 5);
  return [{type: 'M', ...from}, ...elbows.map(p => ({type: 'L' as const, ...p})), {type: 'L', ...to},
    {type: 'M', x: tip, y: clampY(to.y - 3)}, {type: 'L', ...to}, {type: 'L', x: tip, y: clampY(to.y + 3)}];
}

/** Plan explicit task dates, hierarchy visibility, milestones and finish-to-start links. */
export function planGantt(input: PlanGanttSpec, inputOptions: PlanOptions, taskLimit: number): PlanGanttResult {
  try {
    const spec = record(input, ['family', 'title', 'description', 'axes', 'tasks', 'color'], ['family', 'title', 'axes', 'tasks'], 'spec');
    const axes = record(spec.axes, ['x'], ['x'], 'spec.axes');
    const axis = parseTemporalAxis(axes.x, 'spec.axes.x');
    const title = text(spec.title, 'spec.title', 512, true);
    const description = spec.description === undefined ? '' : text(spec.description, 'spec.description', 2048, true);
    const paint = spec.color === undefined ? defaultPalette('light', false).series[0]! : color(spec.color, 'spec.color');
    const {gantt, capacity: _capacity, ...temporal} = inputOptions;
    const options = temporalOptions(temporal, axis, SERIES_IDS);
    const layout = record(gantt === undefined ? {} : gantt, ['firstRow', 'rowHeight'], [], 'options.gantt');
    const rowHeight = layout.rowHeight === undefined ? 24 : number(layout.rowHeight, 'options.gantt.rowHeight', 16, 96);
    const requested = layout.firstRow === undefined ? 0 : number(layout.firstRow, 'options.gantt.firstRow', 0, 100000);
    if (!Number.isInteger(requested)) fail('options.gantt.firstRow', 'BAD_ROW_INDEX');
    const schedule = prepareSchedule(spec.tasks, axis, taskLimit);
    const hidden = options.hidden.has(SERIES_ID);
    const ganttTasks = hidden ? hiddenTasks(schedule) : schedule.tasks;
    // Row-label space belongs to the host, outside the logical time plot.
    const plot = {x: 8, y: 18, width: options.width - 20, height: options.height - 62};
    const total = hidden ? 0 : schedule.rows.length;
    const count = gantt === undefined && total <= 256 ? total
      : Math.min(total, Math.max(1, Math.floor(plot.height / rowHeight)));
    const first = Math.min(requested, total - count);
    const ganttRows = {first, count, total, rowHeight};
    const projection = temporalProjection(axis, schedule.extent, [], false, plot, options);
    // Rows are already distinct and strictly ordered. Their centers are an
    // evenly spaced band scale with half a step of padding on each edge.
    const rowSpan = plot.y + plot.height - plot.y;
    const bandWidth = count ? rowSpan / count * (1 - ROW_GAP_RATIO) : 0;
    const height = Math.min(32, bandWidth * .8);

    const observations: PlanGanttFrame['observations'][number][] = [];
    const commands: PlanCommand[] = [], nodeCommands: PlanCommand[] = [], bars: PlanBar[] = [];
    const anchors = schedule.dependencyCount && count ? new Map<string, Anchors>() : undefined;
    const direction = axis.reversed ? -1 : 1;
    const [min, max] = projection.domain;
    const inside = (value: number) => value >= min && value <= max;
    const clipX = (x: number) => Math.max(plot.x, Math.min(plot.x + plot.width, x));
    const yLabels: {id: string; y: number; label: string}[] = [];
    for (let row = 0; row < count; row++) {
      const task = schedule.rows[first + row]!;
      const y = plot.y + rowSpan * ((row + .5) / count);
      yLabels.push({id: task.id, y, label: task.label});
      if (task.missing) continue;
      const start = task.start!, end = task.milestone ? start : task.end!;
      if (end < min || start > max) continue;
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
        x, y, xValue: start, color: paint, gantt: task, hit,
        interval: {type: axis.type, rowId: task.id, rowLabel: task.label, start, end, duration: end - start,
          ...(task.completed === undefined ? {} : {completed: task.completed})}});
    }
    const ganttDependencies: PlanGanttDependency[] = [];
    if (anchors) {
      for (let row = 0; row < count; row++) {
        const task = schedule.rows[first + row]!;
        const to = anchors.get(task.id)?.start;
        if (!to) continue;
        for (const fromId of task.dependencies) {
          const from = anchors.get(fromId)?.finish;
          if (from) ganttDependencies.push({fromId, toId: task.id, commands: routeDependency(from, to, direction, plot)});
        }
      }
    }
    const result: PlanGanttFrame = {schema: 'nc-plan/1', family: 'gantt', title, description,
      unit: axis.type === 'time' ? 'ms' : axis.unit ?? '', width: options.width, height: options.height,
      legend: [], series: count ? [{id: SERIES_ID, name: title, color: paint, commands, bars, nodeCommands}] : [],
      observations, ganttTasks, ganttRows, ganttDependencies, labels: projection.labels, yLabels,
      grid: yLabels.map(row => ({y: row.y, label: ''})), references: projection.references,
      ...(projection.viewport === undefined ? {} : {viewport: projection.viewport})};
    return freezePlan({status: observations.length ? 'ok' : 'empty', frame: result});
  } catch (error) {
    return planningFailure(error);
  }
}
