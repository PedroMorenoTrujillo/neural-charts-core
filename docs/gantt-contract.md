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
- The planner accepts up to 256 tasks and 2,048 dependencies.

`frame.ganttTasks` preserves source dates, progress and hierarchy for accessible summaries and exports. `frame.ganttDependencies` provides connector and arrowhead commands. The `tasks` series contains task backgrounds in `commands`, solid fills in `bars`, and milestone diamonds in `nodeCommands`. Each visible, in-window task has an observation with the original task ID and an `interval`.
