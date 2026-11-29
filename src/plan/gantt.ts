import {array, color, fail, number, record, text} from '../internal/data/validation.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import type {Plot} from '../internal/layout/frame.js';
import {createBandScale, createCategoryFrame} from '../internal/math/category.js';
import type {PlanGanttDependency, PlanGanttFrame, PlanGanttResult, PlanGanttSpec, PlanGanttTaskSummary} from '../public/gantt-plan-types.js';
import type {PlanBar, PlanCommand, PlanOptions} from '../public/plan-types.js';
import type {PlanTemporalAxis} from '../public/temporal-plan-types.js';
import {planningFailure} from './diagnostics.js';
import {freezePlan, isReusablePlanArray} from './input.js';
import {planCapacity} from './capacity.js';
import {optionalBoolean, parseTemporalAxis, temporalOptions, temporalProjection, temporalValue} from './temporal-axis.js';
import {hitRectangle, rectangleCommands} from './xrange.js';

const MAX_DEPENDENCIES_PER_TASK = 64;
const SERIES_ID = 'tasks';
const SERIES_IDS = new Set([SERIES_ID]);
const preparedSchedules = new WeakMap<object, Map<PlanTemporalAxis['type'], PreparedSchedule>>();

interface Task {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
  readonly collapsed: boolean;
  readonly dependencies: readonly string[];
  readonly start: number | null;
  readonly end: number | null;
  readonly completed?: number | null;
  readonly milestone: boolean;
  readonly path: string;
}

interface PreparedSchedule {
  readonly tasks: readonly PlanGanttTaskSummary[];
  readonly rows: readonly PlanGanttTaskSummary[];
  readonly extent: readonly number[];
  readonly dependencyCount: number;
}

function prepareSchedule(input: unknown, axis: PlanTemporalAxis, limit: number): PreparedSchedule {
  const cached = Array.isArray(input) ? preparedSchedules.get(input)?.get(axis.type) : undefined;
  if (cached) {
    if (cached.tasks.length > limit || cached.dependencyCount > limit * 4) fail('spec.tasks', 'RESOURCE_LIMIT');
    return cached;
  }
  const source = array(input, limit, 'spec.tasks');
  const known = new Map<string, Task>();
  let min = Infinity, max = -Infinity;
  let dependencyCount = 0;
  for (const [index, item] of source.entries()) {
    const path = `spec.tasks[${index}]`;
    const raw = record(item, ['id', 'label', 'parentId', 'collapsed', 'dependencies', 'start', 'end', 'completed', 'milestone'], ['id', 'label', 'start'], path);
    const id = text(raw.id, path + '.id', 256);
    if (known.has(id)) fail(path + '.id', 'DUPLICATE_ID');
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
    const dependencies = raw.dependencies === undefined ? [] :
      array(raw.dependencies, MAX_DEPENDENCIES_PER_TASK, path + '.dependencies')
        .map((value, index) => text(value, `${path}.dependencies[${index}]`, 256));
    dependencyCount += dependencies.length;
    if (dependencyCount > limit * 4) fail(path + '.dependencies', 'RESOURCE_LIMIT');
    if (dependencies.length > 1 && new Set(dependencies).size !== dependencies.length) fail(path + '.dependencies', 'DUPLICATE_ID');
    const completed = raw.completed === undefined || raw.completed === null ? raw.completed : number(raw.completed, path + '.completed', 0, 1);
    known.set(id, {id, path, label: text(raw.label, path + '.label', 256, true), milestone, start, end, dependencies,
      collapsed: optionalBoolean(raw.collapsed, path + '.collapsed') ?? false,
      ...(raw.parentId === undefined ? {} : {parentId: text(raw.parentId, path + '.parentId', 256)}),
      ...(completed === undefined ? {} : {completed})});
  }
  for (const task of known.values()) {
    if (task.parentId !== undefined && !known.has(task.parentId)) fail(task.path + '.parentId', 'UNKNOWN_TASK');
    for (const [index, predecessor] of task.dependencies.entries()) {
      if (!known.has(predecessor)) fail(`${task.path}.dependencies[${index}]`, 'UNKNOWN_TASK');
    }
  }
  if (dependencyCount) checkDependencies(known);
  const {tasks, rows} = summarize(known);
  const schedule = freezePlan({tasks, rows, extent: min === Infinity ? [] : [min, max], dependencyCount});
  if (isReusablePlanArray(source)) {
    const modes = preparedSchedules.get(source) ?? new Map();
    modes.set(axis.type, schedule);
    preparedSchedules.set(source, modes);
  }
  return schedule;
}

function checkDependencies(tasks: ReadonlyMap<string, Task>): void {
  const state = new Map<string, 1 | 2>();
  const stack: {task: Task; next: number}[] = [];
  for (const task of tasks.values()) {
    if (state.has(task.id)) continue;
    state.set(task.id, 1);
    stack.push({task, next: 0});
    while (stack.length) {
      const current = stack.at(-1)!;
      const predecessor = current.task.dependencies[current.next++];
      if (predecessor === undefined) {
        state.set(current.task.id, 2);
        stack.pop();
      } else if (state.get(predecessor) === 1) {
        fail(current.task.path + '.dependencies', 'CYCLIC_TASK_DEPENDENCIES');
      } else if (!state.has(predecessor)) {
        state.set(predecessor, 1);
        stack.push({task: tasks.get(predecessor)!, next: 0});
      }
    }
  }
}

function summarize(tasks: ReadonlyMap<string, Task>) {
  const children = new Map<string | undefined, Task[]>();
  for (const task of tasks.values()) {
    let group = children.get(task.parentId);
    if (group === undefined) children.set(task.parentId, group = []);
    group.push(task);
  }
  const summaries: PlanGanttTaskSummary[] = [], rows: PlanGanttTaskSummary[] = [];
  const stack = [{group: children.get(undefined) ?? [], index: 0, visible: true}];
  while (stack.length) {
    const level = stack.at(-1)!;
    const task = level.group[level.index++];
    if (!task) { stack.pop(); continue; }
    const descendants = children.get(task.id), collapsed = !!descendants && task.collapsed;
    const summary = {id: task.id, label: task.label, depth: stack.length - 1, hasChildren: !!descendants,
      collapsed, visible: level.visible, milestone: task.milestone, start: task.start, end: task.end,
      dependencies: task.dependencies, missing: task.start === null || (!task.milestone && task.end === null),
      ...(task.parentId === undefined ? {} : {parentId: task.parentId}),
      ...(task.completed === undefined ? {} : {completed: task.completed})};
    summaries.push(summary);
    if (level.visible) rows.push(summary);
    if (descendants) stack.push({group: descendants, index: 0, visible: level.visible && !collapsed});
  }
  if (summaries.length !== tasks.size) {
    const reached = new Set(summaries.map(task => task.id));
    for (const task of tasks.values()) {
      if (!reached.has(task.id)) fail(task.path + '.parentId', 'CYCLIC_TASK_HIERARCHY');
    }
  }
  return {tasks: summaries, rows};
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
export function planGantt(input: PlanGanttSpec, inputOptions: PlanOptions): PlanGanttResult {
  try {
    const spec = record(input, ['family', 'title', 'description', 'axes', 'tasks', 'color'], ['family', 'title', 'axes', 'tasks'], 'spec');
    const axes = record(spec.axes, ['x'], ['x'], 'spec.axes');
    const axis = parseTemporalAxis(axes.x, 'spec.axes.x');
    const title = text(spec.title, 'spec.title', 512, true);
    const description = spec.description === undefined ? '' : text(spec.description, 'spec.description', 2048, true);
    const paint = spec.color === undefined ? defaultPalette('light', false).series[0]! : color(spec.color, 'spec.color');
    const {gantt, capacity, ...temporal} = inputOptions;
    const options = temporalOptions(temporal, axis, SERIES_IDS);
    const layout = record(gantt === undefined ? {} : gantt, ['firstRow', 'rowHeight'], [], 'options.gantt');
    const rowHeight = layout.rowHeight === undefined ? 24 : number(layout.rowHeight, 'options.gantt.rowHeight', 16, 96);
    const requested = layout.firstRow === undefined ? 0 : number(layout.firstRow, 'options.gantt.firstRow', 0, 100000);
    if (!Number.isInteger(requested)) fail('options.gantt.firstRow', 'BAD_ROW_INDEX');
    const schedule = prepareSchedule(spec.tasks, axis, planCapacity(capacity).points);
    const hidden = options.hidden.has(SERIES_ID);
    const ganttTasks = hidden ? schedule.tasks.map(task => ({...task, visible: false})) : schedule.tasks;
    // Row-label space belongs to the host, outside the logical time plot.
    const plot = {x: 8, y: 18, width: options.width - 20, height: options.height - 62};
    const total = hidden ? 0 : schedule.rows.length;
    const count = gantt === undefined && total <= 256 ? total
      : Math.min(total, Math.max(1, Math.floor(plot.height / rowHeight)));
    const first = Math.min(requested, total - count);
    const rows = schedule.rows.slice(first, first + count);
    const ganttRows = {first, count, total, rowHeight};
    const projection = temporalProjection(axis, schedule.extent, [], false, plot, options);
    const category = createCategoryFrame(rows.map(row => row.id), [plot.y, plot.y + plot.height], .5);
    if (category.status === 'invalid') fail(category.diagnostic.path, category.diagnostic.reason, category.diagnostic.code);
    const bands = createBandScale(category.value, .16);
    if (bands.status === 'invalid') fail(bands.diagnostic.path, bands.diagnostic.reason, bands.diagnostic.code);

    const observations: PlanGanttFrame['observations'][number][] = [];
    const commands: PlanCommand[] = [], nodeCommands: PlanCommand[] = [], bars: PlanBar[] = [];
    const anchors = new Map<string, Anchors>();
    const direction = axis.reversed ? -1 : 1;
    const [min, max] = projection.domain;
    const inside = (value: number) => value >= min && value <= max;
    const clipX = (x: number) => Math.max(plot.x, Math.min(plot.x + plot.width, x));
    const yLabels: {id: string; y: number; label: string}[] = [];
    for (const task of rows) {
      const band = bands.value.band(task.id);
      if (!band) continue;
      const y = band.center;
      yLabels.push({id: task.id, y, label: task.label});
      if (task.missing) continue;
      const start = task.start!, end = task.milestone ? start : task.end!;
      if (end < min || start > max) continue;
      const x0 = projection.map(Math.max(min, start))!, x1 = projection.map(Math.min(max, end))!;
      const low = Math.min(x0, x1), high = Math.max(x0, x1), x = low / 2 + high / 2;
      const height = Math.min(32, band.width * .8);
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
      anchors.set(task.id, {
        ...(inside(start) ? {start: {x: clipX(x0 - extent * direction), y}} : {}),
        ...(inside(end) ? {finish: {x: clipX(x1 + extent * direction), y}} : {}),
      });
      const hit = hitRectangle(clipX(low - extent), top, clipX(high + extent), bottom, {...plot, y: band.start, height: band.width});
      observations.push({id: {seriesId: SERIES_ID, pointId: task.id}, label: task.label, seriesName: title, value: end - start,
        x, y, xValue: start, color: paint, gantt: task, hit,
        interval: {type: axis.type, rowId: task.id, rowLabel: task.label, start, end, duration: end - start,
          ...(task.completed === undefined ? {} : {completed: task.completed})}});
    }
    const ganttDependencies: PlanGanttDependency[] = [];
    for (const task of rows) {
      const to = anchors.get(task.id)?.start;
      if (!to) continue;
      for (const fromId of task.dependencies) {
        const from = anchors.get(fromId)?.finish;
        if (from) ganttDependencies.push({fromId, toId: task.id, commands: routeDependency(from, to, direction, plot)});
      }
    }
    const result: PlanGanttFrame = {schema: 'nc-plan/1', family: 'gantt', title, description,
      unit: axis.type === 'time' ? 'ms' : axis.unit ?? '', width: options.width, height: options.height,
      legend: [], series: rows.length ? [{id: SERIES_ID, name: title, color: paint, commands, bars, nodeCommands}] : [],
      observations, ganttTasks, ganttRows, ganttDependencies, labels: projection.labels, yLabels,
      grid: yLabels.map(row => ({y: row.y, label: ''})), references: projection.references,
      ...(projection.viewport === undefined ? {} : {viewport: projection.viewport})};
    return freezePlan({status: observations.length ? 'ok' : 'empty', frame: result});
  } catch (error) {
    return planningFailure(error);
  }
}
