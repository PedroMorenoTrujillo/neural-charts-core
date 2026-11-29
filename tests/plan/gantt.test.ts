import {expect, it} from 'vitest';
import {planChart, preparePlanRegionHit, transformPlanViewport, type PlanGanttSpec, type PlanGanttTask} from '../../src/plan.js';

const options = {width: 640, height: 330, viewport: {axes: 'x'}} as const;
const tasks = [
  {id: 'brief', label: 'Brief', parentId: 'work', start: 0, end: 10, completed: .5},
  {id: 'work', label: 'Work', start: 0, end: 30, completed: 0},
  {id: 'implementation', label: 'Implementation', parentId: 'work', start: 10, end: 25, dependencies: ['brief']},
  {id: 'release', label: 'Release', milestone: true, start: 30, dependencies: ['implementation']},
  {id: 'follow-up', label: 'Follow-up', start: null, end: null, completed: null},
] satisfies readonly PlanGanttTask[];
const source = {family: 'gantt', title: 'Release schedule', axes: {x: {type: 'linear'}}, tasks} satisfies PlanGanttSpec;

function planned(data: PlanGanttSpec = source) {
  const result = planChart(data, options);
  if (result.status === 'invalid') throw Error(JSON.stringify(result.diagnostic));
  return result.frame;
}

it('plans the hierarchy, progress, missing dates, a milestone and dependencies through the public entry point', () => {
  const frame = planned();
  expect(frame.family).toBe('gantt');
  expect(frame.yLabels?.map(task => task.id)).toEqual(['work', 'brief', 'implementation', 'release', 'follow-up']);
  expect(frame.ganttTasks?.map(task => [task.id, task.depth, task.hasChildren, task.missing])).toEqual([
    ['work', 0, true, false], ['brief', 1, false, false], ['implementation', 1, false, false],
    ['release', 0, false, false], ['follow-up', 0, false, true],
  ]);
  expect(frame.series[0]?.bars?.map(bar => bar.pointId)).toEqual(['brief', 'implementation']);
  expect(frame.series[0]?.nodeCommands?.map(c => c.type)).toEqual(['M', 'L', 'L', 'L', 'Z']);
  expect(frame.observations.find(x => x.id.pointId === 'release')).toMatchObject({
    gantt: {start: 30, end: null, milestone: true},
    interval: {start: 30, end: 30, duration: 0},
  });
  expect(frame.ganttDependencies?.map(edge => [edge.fromId, edge.toId])).toEqual([['brief', 'implementation'], ['implementation', 'release']]);
  expect(Object.isFrozen(frame.ganttTasks?.[0])).toBe(true);
});

it('collapses descendants without moving the time scale or creating links to hidden predecessors', () => {
  const frame = planned({...source, tasks: tasks.map(task => task.id === 'work' ? {...task, collapsed: true} : task)});
  expect(frame.yLabels?.map(task => task.id)).toEqual(['work', 'release', 'follow-up']);
  expect(frame.ganttTasks?.find(task => task.id === 'brief')?.visible).toBe(false);
  expect(frame.ganttDependencies).toEqual([]);
  expect(frame.labels).toEqual(planned().labels);
});

it('rejects ambiguous task IDs, unknown links and cyclic dependencies or ancestry', () => {
  const task = (id: string, extra: Partial<PlanGanttTask> = {}): PlanGanttTask => ({id, label: id, start: 1, end: 2, ...extra}) as PlanGanttTask;
  const bad: readonly [readonly PlanGanttTask[], string][] = [
    [[task('a'), task('a')], 'DUPLICATE_ID'],
    [[task('a', {parentId: 'missing'})], 'UNKNOWN_TASK'],
    [[task('a', {dependencies: ['missing']})], 'UNKNOWN_TASK'],
    [[task('a', {dependencies: ['b']}), task('b', {dependencies: ['a']})], 'CYCLIC_TASK_DEPENDENCIES'],
    [[task('a', {parentId: 'b'}), task('b', {parentId: 'a'})], 'CYCLIC_TASK_HIERARCHY'],
    [[task('a', {milestone: true})], 'MILESTONE_HAS_INTERVAL'],
  ];
  for (const [tasks, reason] of bad) {
    expect(planChart({...source, tasks}, options)).toMatchObject({status: 'invalid', diagnostic: {reason}});
  }
});

it('clips progress in a window, skips links with endpoints outside, and keeps original task values', () => {
  const frame = planned();
  const zoomed = transformPlanViewport(frame.viewport!, {type: 'zoom', factor: 2});
  if (zoomed.status === 'invalid') throw Error(JSON.stringify(zoomed.diagnostic));
  const result = planChart(source, {...options, viewport: {axes: 'x', value: {x: [8, 12]}}});
  if (result.status === 'invalid') throw Error(JSON.stringify(result.diagnostic));
  expect(result.frame.observations.find(task => task.id.pointId === 'brief')?.interval).toMatchObject({start: 0, end: 10, completed: .5});
  expect(result.frame.series[0]?.bars?.map(bar => bar.pointId)).toEqual(['implementation']);
  expect(result.frame.ganttDependencies?.map(link => [link.fromId, link.toId])).toEqual([['brief', 'implementation']]);
  expect(result.frame.ganttTasks?.find(task => task.id === 'release')?.visible).toBe(true);
});

it('supports UTC timestamps, reversed axes and hidden series without fabricating geometry', () => {
  const start = Date.UTC(2026, 10, 20), end = Date.UTC(2026, 10, 23);
  const data: PlanGanttSpec = {family: 'gantt', title: 'UTC schedule', axes: {x: {type: 'time', reversed: true}}, tasks: [
    {id: 'a', label: 'Task', start, end},
    {id: 'b', label: 'Milestone', milestone: true, start: end, dependencies: ['a']},
  ]};
  const frame = planned(data);
  expect(frame.observations[0]?.xValue).toBe(start);
  expect(frame.ganttDependencies).toHaveLength(1);
  expect(frame.labels[0]!.x).toBeGreaterThan(frame.labels.at(-1)!.x);
  expect(planChart(data, {...options, hiddenSeriesIds: ['tasks']})).toMatchObject({
    status: 'empty', frame: {observations: [], ganttDependencies: [], ganttTasks: [{visible: false}, {visible: false}]},
  });
});

it('uses the available time plot at narrow widths', () => {
  const result = planChart(source, {...options, width: 144});
  if (result.status === 'invalid') throw Error(JSON.stringify(result.diagnostic));
  const plot = result.frame.viewport!.plot!;
  expect(plot.width / result.frame.width).toBeGreaterThan(.8);
  expect(result.frame.series[0]?.bars?.[0]?.x).toBe(plot.x);
  expect(result.frame.ganttDependencies).toHaveLength(2);
});

it('hit-tests the original task and milestone in a dense schedule', () => {
  const dense = Array.from({length: 24}, (_, index): PlanGanttTask => ({
    id: 'task-' + index, label: 'Task ' + index, start: 0, end: 10,
  }));
  dense.push({id: 'launch', label: 'Launch', milestone: true, start: 10});
  const result = planChart({...source, tasks: dense}, {...options, height: 180});
  if (result.status === 'invalid') throw Error(JSON.stringify(result.diagnostic));
  const hit = preparePlanRegionHit(result.frame);
  expect(result.frame.observations).toHaveLength(25);
  for (const point of result.frame.observations) {
    expect(hit?.query(point.x, point.y)?.id).toEqual(point.id);
  }
  expect(hit?.query(-10, -10)).toBeUndefined();
});
