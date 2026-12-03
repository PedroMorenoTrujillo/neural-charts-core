# Gantt planning

`planChart` accepts `PlanGanttSpec` with a linear or time axis at `axes.x`. Each task has a unique ID and occupies one row. Time axes take UTC timestamps in milliseconds.

```ts
import {planChart, type PlanGanttSpec} from '@neural-charts/core/plan';

const schedule = {
  family: 'gantt',
  title: 'Launch schedule',
  axes: {x: {type: 'linear', unit: 'days'}},
  tasks: [
    {id: 'work', label: 'Delivery', start: 0, end: 12},
    {id: 'build', label: 'Build', parentId: 'work', start: 0, end: 8, completed: 0.5},
    {id: 'qa', label: 'QA', parentId: 'work', start: 8, end: 12, dependencies: ['build']},
    {id: 'launch', label: 'Launch', milestone: true, start: 12, dependencies: ['qa']},
  ],
} satisfies PlanGanttSpec;

const result = planChart(schedule, {width: 720, height: 360, viewport: {axes: 'x'}});
```

- `parentId` refers to a task in the same schedule. Rows appear in hierarchy order and preserve input order among siblings. Set a parent's `collapsed` to hide its descendants while keeping the same time scale.
- `dependencies` lists predecessor IDs. Connectors run from the predecessor's finish to the task's start and appear when both anchors are visible. Core validates IDs and rejects cycles in hierarchy or dependencies. Callers supply and update task dates.
- Tasks supply `start` and `end`. Use `null` for an unknown date. Milestones take a single `start` and appear as diamonds. Progress uses a fraction from 0 to 1. Omit it for an ordinary filled task bar or use `null` to indicate unknown progress.
- The default capacity is 10,000 tasks. Set `capacity.points` to raise it up to 100,000. Each task accepts up to 64 predecessors. The total is bounded by four times the configured task capacity and by the planner's input budget.
- Set `gantt: {rowHeight: 24, firstRow: 0}` in the planning options to project a vertical window. `firstRow` counts expanded rows from zero and is clamped when the schedule or viewport shrinks. The supported row height is 16–96 px. Without a Gantt window setting, schedules with up to 256 expanded rows keep their existing layout. Larger schedules start with a window automatically.
- Declare `resources: [{id, label}]` and assign each task a `resourceId` to put several tasks in one resource row. Empty declared rows stay visible. Set `gantt.groupBy: 'task'` to return to one row per task.
- Give a parent `summary: 'children'` to derive its dates from scheduled descendants, including hidden descendants. A declared `null` date on a regular task still means unknown.
- Set `gantt.orientation: 'vertical'` to display time vertically and project task or resource lanes into columns. The viewport still uses logical axis X for time.
- Connector defaults belong in `gantt.connectors`. To override a link, use `dependencies: [{from: 'predecessor', dash: 'dotted', endMarker: 'diamond'}]`. String IDs still work. Connectors support orthogonal and straight routing, corner rounding, line color, width, dash and markers.

`frame.ganttRows` reports the applied viewport's first row, visible count, total expanded rows and configured row height. `frame.ganttTasks` preserves the full source dates, progress and hierarchy for summaries and exports. `frame.ganttDependencies` provides connector and arrowhead commands for tasks with both anchors in the viewport. Each plotted task has an observation with the original task ID and an `interval`. Reusing the immutable task array lets Core share the prepared hierarchy when you scroll or zoom.
