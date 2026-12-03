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

it('allows bars to fill a row and keeps the full bar interactive without touching adjacent rows', () => {
  const data = {...source, tasks: [
    {id: 'first', label: 'First', start: 0, end: 15},
    {id: 'second', label: 'Second', start: 0, end: 15},
  ]} satisfies PlanGanttSpec;
  const result = planChart(data, {...options, gantt: {barHeightRatio: 'auto'}});
  if (result.status === 'invalid' || !result.frame.viewport?.plot) throw Error('Expected Gantt time plot');
  const {frame} = result;
  const [first, second] = frame.series[0]!.bars!;
  const height = frame.viewport!.plot!.height / 2;
  expect(first!.height).toBeCloseTo(height);
  expect(first!.y + first!.height).toBeCloseTo(second!.y);
  const hit = preparePlanRegionHit(frame);
  expect(hit?.query(first!.x + first!.width / 2, first!.y + 1)?.id.pointId).toBe('first');
  expect(hit?.query(second!.x + second!.width / 2, second!.y + 1)?.id.pointId).toBe('second');
  expect(planned(data).series[0]?.bars?.[0]?.height).toBe(32);
  const half = planChart(data, {...options, gantt: {barHeightRatio: .5}});
  if (half.status === 'invalid') throw Error(half.diagnostic.reason);
  expect(half.frame.series[0]?.bars?.[0]?.height).toBeCloseTo(height / 2);
  expect(planChart(data, {...options, gantt: {barHeightRatio: 1.1}}).status).toBe('invalid');
});

it('groups several jobs into each resource row, preserving empty rows and task identity', () => {
  const data = {
    ...source,
    resources: [
      {id: 'north', label: 'North depot'}, {id: 'south', label: 'South depot'}, {id: 'idle', label: 'Available depot'},
    ],
    tasks: [
      {id: 'first', label: 'First delivery', resourceId: 'south', start: 0, end: 10},
      {id: 'collect', label: 'Collection', resourceId: 'north', start: 10, end: 20, dependencies: ['first']},
      {id: 'second', label: 'Second delivery', resourceId: 'south', start: 20, end: 30, dependencies: ['collect']},
    ],
  } satisfies PlanGanttSpec;
  const frame = planned(data);
  expect(frame.ganttRows).toMatchObject({total: 3, groupBy: 'resource'});
  expect(frame.yLabels?.map(row => row.id)).toEqual(['north', 'south', 'idle']);
  const south = frame.observations.filter(task => task.interval?.rowId === 'south');
  expect(south.map(task => task.id.pointId)).toEqual(['first', 'second']);
  expect(south[0]!.y).toBe(south[1]!.y);
  expect(south[0]!.interval?.rowLabel).toBe('South depot');
  expect(frame.ganttDependencies?.map(({fromId, toId}) => [fromId, toId])).toEqual([
    ['first', 'collect'], ['collect', 'second'],
  ]);
  const hit = preparePlanRegionHit(frame);
  for (const point of south) expect(hit?.query(point.x, point.y)?.id.pointId).toBe(point.id.pointId);

  const result = planChart(data, {...options, gantt: {groupBy: 'task'}});
  if (result.status === 'invalid') throw Error(result.diagnostic.reason);
  expect(result.frame.yLabels?.map(row => row.id)).toEqual(['first', 'collect', 'second']);
  const windowed = planChart(data, {...options, height: 120, gantt: {rowHeight: 40, firstRow: 1}});
  if (windowed.status === 'invalid') throw Error(windowed.diagnostic.reason);
  expect(windowed.frame.yLabels?.map(row => row.id)).toEqual(['south']);
  expect(windowed.frame.observations.map(task => task.id.pointId)).toEqual(['first', 'second']);
  expect(windowed.frame.ganttDependencies).toEqual([]);
});

it('rejects invalid resource declarations or missing assignments in resource view', () => {
  const resources = [{id: 'studio', label: 'Studio'}];
  const data = {...source, resources};
  expect(planChart(data, options)).toMatchObject({status: 'invalid', diagnostic: {reason: 'GANTT_RESOURCE_ASSIGNMENT_REQUIRED'}});
  expect(planChart({...data, resources: [...resources, ...resources]}, options))
    .toMatchObject({status: 'invalid', diagnostic: {reason: 'DUPLICATE_ID'}});
  expect(planChart({...data, tasks: [{id: 'task', label: 'Task', start: 0, end: 1, resourceId: 'missing'}]}, options))
    .toMatchObject({status: 'invalid', diagnostic: {reason: 'UNKNOWN_GANTT_RESOURCE'}});
});

it('seeks an ordered resource window and preserves overlap order on disordered input', () => {
  const task = (id: string, start: number, end: number) => ({id, label: id, resourceId: 'line', start, end});
  const before = task('before', 0, 10), first = task('first', 10, 25), second = task('second', 20, 35);
  const last = task('last', 35, 40), after = task('after', 40, 50);
  const data = {...source, resources: [{id: 'line', label: 'Line'}]};
  const viewport = {...options, viewport: {axes: 'x', value: {x: [20, 35]}}} as const;
  for (const [tasks, expected] of [
    [[before, first, second, last, after], ['first', 'second', 'last']],
    [[before, second, first, last, after], ['second', 'first', 'last']],
    [[before, task('long', 5, 49), first, second, last, after], ['long', 'first', 'second', 'last']],
  ] as const) {
    const result = planChart({...data, tasks}, viewport);
    if (result.status === 'invalid') throw Error(result.diagnostic.reason);
    expect(result.frame.observations.map(item => item.id.pointId)).toEqual(expected);
  }
});

it('indexes a large unordered lane without dropping long spans, milestones or boundary tasks', () => {
  const tasks: PlanGanttTask[] = Array.from({length: 2048}, (_, index) => {
    const start = (index * 821 % 2048) * 10;
    const id = 'task-' + index;
    return {id, label: id, resourceId: 'line', start, end: start + (index % 13 ? 9 : 5000)};
  });
  tasks.splice(12, 0, {id: 'milestone', label: 'Milestone', resourceId: 'line', start: 19000, milestone: true});
  const data = {...source, tasks, resources: [{id: 'line', label: 'Line'}]};
  for (const [min, max] of [[1000, 1000.5], [19000, 19020], [19020, 19030]] as const) {
    const result = planChart(data, {...options, viewport: {axes: 'x', value: {x: [min, max]}}});
    if (result.status === 'invalid') throw Error(result.diagnostic.reason);
    const displayed = result.frame.viewport?.displayed.x;
    if (!displayed) throw Error('Expected viewport');
    const expected = tasks.filter(task => task.start! <= displayed[1] && (task.end ?? task.start!) >= displayed[0]);
    expect(result.frame.observations.map(item => item.id.pointId)).toEqual(expected.map(task => task.id));
  }
});

it('inherits connector defaults and applies per-dependency style and geometry', () => {
  const data = {...source, tasks: [
    {id: 'origin', label: 'Origin', start: 0, end: 4},
    {id: 'next', label: 'Next', start: 10, end: 15,
      dependencies: [{from: 'origin', routing: 'straight', dash: 'dotted', startMarker: 'diamond', endMarker: 'none'}]},
    {id: 'finish', label: 'Finish', start: 20, end: 25, dependencies: ['next']},
  ]} satisfies PlanGanttSpec;
  const r = planChart(data, {...options, gantt: {connectors: {color: '#3050cc', width: 2, cornerRadius: 5}}});
  if (r.status === 'invalid') throw Error(r.diagnostic.reason);
  expect(r.frame.ganttTasks?.[1]?.dependencies).toEqual(['origin']);
  const [straight, rounded] = r.frame.ganttDependencies!;
  expect(straight).toMatchObject({fromId: 'origin', toId: 'next', style: {color: '#3050cc', width: 2, dash: 'dotted'}});
  expect(straight?.commands.map(command => command.type)).toEqual(['M', 'L', 'M', 'L', 'L', 'L', 'Z']);
  expect(rounded?.commands.some(command => command.type === 'Q')).toBe(true);
  expect(rounded?.style).toEqual({color: '#3050cc', width: 2});
  for (const dependencies of [[{from: 'no-such-task'}], ['origin', {from: 'origin'}], [{from: 'origin', width: -1}]] as const) {
    expect(planChart({...data, tasks: [data.tasks[0]!, {...data.tasks[1]!, dependencies}]}, options).status).toBe('invalid');
  }
});

it('transposes the timeline, task geometry and hit regions while keeping time on logical viewport X', () => {
  const horizontal = planChart(source, {...options, width: 330, height: 640});
  const vertical = planChart(source, {...options, gantt: {orientation: 'vertical'}});
  if (horizontal.status === 'invalid' || vertical.status === 'invalid') throw Error('Expected valid plans');
  expect(vertical.frame.ganttRows?.orientation).toBe('vertical');
  expect(vertical.frame.labels.map(label => label.label)).toEqual(horizontal.frame.yLabels?.map(label => label.label));
  expect(vertical.frame.grid.map(tick => [tick.y, tick.label])).toEqual(horizontal.frame.labels.map(tick => [tick.x, tick.label]));
  expect(vertical.frame.viewport?.axes).toBe('x');
  expect(vertical.frame.viewport?.plot).toEqual({x: 18, y: 8, width: 578, height: 310});
  const hit = preparePlanRegionHit(vertical.frame);
  for (const [i, point] of vertical.frame.observations.entries()) {
    const original = horizontal.frame.observations[i]!;
    expect([point.x, point.y]).toEqual([original.y, original.x]);
    expect(hit?.query(point.x, point.y)?.id).toEqual(point.id);
  }
  const viewport = vertical.frame.viewport;
  if (!viewport) throw Error('Expected viewport');
  const zoom = transformPlanViewport(viewport, {type: 'zoom', factor: 2});
  expect(zoom).toMatchObject({status: 'ok', value: {x: [7.5, 22.5]}});
});

it('derives parent dates from nested children even when collapsed', () => {
  const schedule = {...source, tasks: [
    {id: 'next', label: 'Next phase', parentId: 'parent', summary: 'children', collapsed: true},
    {id: 'parent', label: 'Entire project', summary: 'children'},
    {id: 'kickoff', label: 'Kickoff', parentId: 'next', start: 1, end: 2},
    {id: 'due', label: 'Due date', parentId: 'next', start: 7, milestone: true},
    {id: 'pending', label: 'Pending', parentId: 'parent', start: null, end: null},
  ]} satisfies PlanGanttSpec;
  const frame = planned(schedule);
  expect(frame.ganttTasks?.slice(0, 2)).toMatchObject([
    {id: 'parent', start: 1, end: 7, dateSource: 'children', missing: false},
    {id: 'next', start: 1, end: 7, dateSource: 'children', collapsed: true},
  ]);
  expect(frame.observations.map(point => point.id.pointId)).toEqual(['parent', 'next']);
  expect(planChart({...schedule, tasks: [schedule.tasks[1]!]}, options))
    .toMatchObject({status: 'invalid', diagnostic: {reason: 'GANTT_SUMMARY_WITHOUT_CHILDREN'}});
});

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

it('reuses immutable visibility snapshots without changing the expanded schedule', () => {
  const schedule = {...source, tasks: Object.freeze(Array.from({length: 24}, (_, index) =>
    Object.freeze({id: 'task-' + index, label: 'Task ' + index, start: 0, end: 10})))};
  const original = planned(schedule);
  const first = planChart(schedule, {...options, hiddenSeriesIds: ['tasks']});
  const next = planChart(schedule, {...options, width: 800, hiddenSeriesIds: ['tasks']});
  if (first.status !== 'empty' || next.status !== 'empty') throw Error('Expected an empty plan');
  expect(first.frame.ganttTasks).toBe(next.frame.ganttTasks);
  expect(first.frame.ganttTasks?.every(task => Object.isFrozen(task) && !task.visible)).toBe(true);
  expect(Object.isFrozen(first.frame.ganttTasks)).toBe(true);
  expect(planned(schedule).ganttTasks).toBe(original.ganttTasks);
  expect(original.ganttTasks?.every(task => task.visible)).toBe(true);
});

it('isolates mutable schedules and refuses to evaluate task or dependency accessors', () => {
  const predecessor = ['start'];
  const schedule = {...source, tasks: [
    {id: 'start', label: 'Start', start: 0, end: 1},
    {id: 'finish', label: 'Finish', start: 1, end: 2, dependencies: predecessor},
  ]};
  const before = planned(schedule);
  schedule.tasks[1]!.label = 'Updated';
  predecessor.length = 0;
  const after = planned(schedule);
  expect(before.ganttTasks?.[1]).toMatchObject({label: 'Finish', dependencies: ['start']});
  expect(after.ganttTasks?.[1]).toMatchObject({label: 'Updated', dependencies: []});
  expect(before.ganttDependencies).toHaveLength(1);
  expect(after.ganttDependencies).toHaveLength(0);

  let accesses = 0;
  const taskGetter = {id: 'task', label: 'Task', end: 1, get start() { accesses++; return 0; }};
  const listGetter = Object.defineProperty(['task'], '0', {enumerable: true, get() { accesses++; return 'task'; }});
  const dependencyGetter = {id: 'task', label: 'Task', start: 0, end: 1, dependencies: listGetter};
  for (const task of [taskGetter, dependencyGetter]) {
    expect(planChart({...source, tasks: [task]}, options)).toMatchObject({
      status: 'invalid', diagnostic: {reason: 'ACCESSOR'},
    });
  }
  expect(accesses).toBe(0);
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

it('projects 100,000 tasks and dependencies without recursing or building offscreen geometry', () => {
  const count = 100_000;
  const chain: readonly PlanGanttTask[] = Object.freeze(Array.from({length: count}, (_, i) => Object.freeze({
    id: String(i), label: 'T' + i, start: i, end: i + 1,
    // Both chains run forward in the input, exercising the deepest dependency traversal.
    ...(i + 1 === count ? {} : {parentId: String(i + 1), dependencies: Object.freeze([String(i + 1)])}),
  })));
  const schedule = {...source, tasks: chain};
  const settings = {...options, capacity: {points: count}, gantt: {rowHeight: 24}};
  const head = planChart(schedule, settings);
  const tail = planChart(schedule, {...settings, gantt: {...settings.gantt, firstRow: count}});
  if (head.status === 'invalid' || tail.status === 'invalid') throw Error(JSON.stringify({head: head.status === 'invalid' && head.diagnostic, tail: tail.status === 'invalid' && tail.diagnostic}));
  expect(head.frame.ganttRows).toEqual({first: 0, count: 11, total: count, rowHeight: 24});
  expect(tail.frame.ganttRows?.first).toBe(count - 11);
  expect(head.frame.ganttTasks).toBe(tail.frame.ganttTasks);
  expect(head.frame.ganttTasks?.at(-1)).toMatchObject({id: '0', depth: count - 1});
  expect(head.frame.observations.map(point => point.id.pointId)).toEqual(Array.from({length: 11}, (_, i) => String(count - i - 1)));
  expect(tail.frame.observations.at(-1)?.id.pointId).toBe('0');
  expect(tail.frame.ganttDependencies).toHaveLength(10);
  expect(tail.frame.labels).toEqual(head.frame.labels);
  expect(tail.frame.viewport?.bounds).toEqual(head.frame.viewport?.bounds);
  expect(planChart(schedule, {...settings, capacity: {points: 1000}}).status).toBe('invalid');
}, 20_000);

it('finds cyclic ancestry and dependencies in separate deep graphs', () => {
  const length = 12_000;
  for (const [field, reason] of [['parentId', 'CYCLIC_TASK_HIERARCHY'], ['dependencies', 'CYCLIC_TASK_DEPENDENCIES']] as const) {
    const cycle = Array.from({length}, (_, index): PlanGanttTask => {
      const next = String((index + 1) % length);
      return {id: String(index), label: '', start: 0, end: 1, ...(field === 'parentId' ? {parentId: next} : {dependencies: [next]})};
    });
    expect(planChart({...source, tasks: cycle}, {...options, capacity: {points: length}})).toMatchObject({
      status: 'invalid', diagnostic: {reason},
    });
  }
});

it('preserves interval and progress geometry across reversed and fractional windows', () => {
  const tasks: PlanGanttTask[] = [];
  for (let i = 0; i < 84; i++) {
    const start = i / 2 - 20, end = start + 12 + i % 5;
    tasks.push({id: String(i), label: '', start, end, completed: (i % 11) / 10});
  }
  for (const reversed of [false, true]) for (const firstRow of [0, 9, 31, 78]) for (const [min, max] of [[-19.5, -5], [-6, 20.25], [2.2, 12.8]] as const) {
    const result = planChart({...source, axes: {x: {type: 'linear', reversed}}, tasks}, {
      ...options, gantt: {firstRow, rowHeight: 24}, viewport: {axes: 'x', value: {x: [min, max]}},
    });
    if (result.status === 'invalid') throw Error(JSON.stringify(result.diagnostic));
    const frame = result.frame, plot = frame.viewport!.plot!, window = frame.ganttRows!;
    const visible = tasks.slice(window.first, window.first + window.count)
      .filter(task => task.end! >= min && task.start! <= max);
    expect(frame.observations.map(point => point.id.pointId)).toEqual(visible.map(task => task.id));
    for (const task of visible) {
      const end = Math.min(max, task.start! + (task.end! - task.start!) * task.completed!);
      const start = Math.max(task.start!, min);
      const bar = frame.series[0]?.bars?.find(point => point.pointId === task.id);
      const expectedWidth = task.completed! > 0 ? Math.max(0, end - start) * plot.width / (max - min) : 0;
      expect(bar?.width ?? 0).toBeCloseTo(expectedWidth, 8);
      if (bar) expect(bar.x).toBeCloseTo(plot.x + plot.width * (reversed ? (max - end) : (start - min)) / (max - min), 8);
    }
  }
});
