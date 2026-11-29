import {array, color, fail, number, record, text} from '../internal/data/validation.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import type {Plot} from '../internal/layout/frame.js';
import {createBandScale, createCategoryFrame} from '../internal/math/category.js';
import type {PlanGanttDependency, PlanGanttFrame, PlanGanttResult, PlanGanttSpec, PlanGanttTaskSummary} from '../public/gantt-plan-types.js';
import type {PlanBar, PlanCommand, PlanOptions} from '../public/plan-types.js';
import type {PlanTemporalAxis} from '../public/temporal-plan-types.js';
import {planningFailure} from './diagnostics.js';
import {freezePlan} from './input.js';
import {optionalBoolean, parseTemporalAxis, temporalOptions, temporalProjection, temporalValue} from './temporal-axis.js';
import {hitRectangle, rectangleCommands} from './xrange.js';

const MAX_TASKS = 256;
const MAX_DEPENDENCIES = 2048;
const SERIES_ID = 'tasks';
const SERIES_IDS = new Set([SERIES_ID]);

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

function validateTasks(input: unknown, axis: PlanTemporalAxis): readonly Task[] {
  const known = new Map<string, Task>();
  let dependencyCount = 0;
  for (const [index, item] of array(input, MAX_TASKS, 'spec.tasks').entries()) {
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
    const dependencies = array(raw.dependencies === undefined ? [] : raw.dependencies, MAX_TASKS, path + '.dependencies')
      .map((value, index) => text(value, `${path}.dependencies[${index}]`, 256));
    dependencyCount += dependencies.length;
    if (dependencyCount > MAX_DEPENDENCIES) fail(path + '.dependencies', 'RESOURCE_LIMIT');
    if (new Set(dependencies).size !== dependencies.length) fail(path + '.dependencies', 'DUPLICATE_ID');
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
  checkAcyclic(known, task => task.parentId === undefined ? [] : [task.parentId], 'parentId', 'CYCLIC_TASK_HIERARCHY');
  checkAcyclic(known, task => task.dependencies, 'dependencies', 'CYCLIC_TASK_DEPENDENCIES');
  return [...known.values()];
}

function checkAcyclic(tasks: ReadonlyMap<string, Task>, links: (task: Task) => readonly string[], field: string, reason: string): void {
  const active = new Set<string>(), finished = new Set<string>();
  function visit(task: Task): void {
    if (finished.has(task.id)) return;
    if (active.has(task.id)) fail(task.path + '.' + field, reason);
    active.add(task.id);
    for (const id of links(task)) visit(tasks.get(id)!);
    active.delete(task.id);
    finished.add(task.id);
  }
  for (const task of tasks.values()) visit(task);
}

function summarize(tasks: readonly Task[], hidden: boolean): readonly PlanGanttTaskSummary[] {
  const children = new Map<string | undefined, Task[]>();
  for (const task of tasks) {
    let group = children.get(task.parentId);
    if (group === undefined) children.set(task.parentId, group = []);
    group.push(task);
  }
  const result: PlanGanttTaskSummary[] = [];
  function append(parentId: string | undefined, depth: number, visible: boolean): void {
    for (const task of children.get(parentId) ?? []) {
      const hasChildren = children.has(task.id);
      const collapsed = hasChildren && task.collapsed;
      result.push({id: task.id, label: task.label, depth, hasChildren, collapsed, visible,
        milestone: task.milestone, start: task.start, end: task.end, dependencies: task.dependencies,
        missing: task.start === null || (!task.milestone && task.end === null),
        ...(parentId === undefined ? {} : {parentId}),
        ...(task.completed === undefined ? {} : {completed: task.completed})});
      if (hasChildren) append(task.id, depth + 1, visible && !collapsed);
    }
  }
  append(undefined, 0, !hidden);
  return result;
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
    const options = temporalOptions(inputOptions, axis, SERIES_IDS);
    const ganttTasks = summarize(validateTasks(spec.tasks, axis), options.hidden.has(SERIES_ID));
    const rows = ganttTasks.filter(task => task.visible);
    // Preserve the time scale when a task group is collapsed.
    const values = ganttTasks.flatMap(task => task.missing ? [] : task.end === null ? [task.start!] : [task.start!, task.end]);
    // Row-label space belongs to the host, outside the logical time plot.
    const plot = {x: 8, y: 18, width: options.width - 20, height: options.height - 62};
    const projection = temporalProjection(axis, values, rows, false, plot, options);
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
      observations, ganttTasks, ganttDependencies, labels: projection.labels, yLabels,
      grid: yLabels.map(row => ({y: row.y, label: ''})), references: projection.references,
      ...(projection.viewport === undefined ? {} : {viewport: projection.viewport})};
    return freezePlan({status: observations.length ? 'ok' : 'empty', frame: result});
  } catch (error) {
    return planningFailure(error);
  }
}
