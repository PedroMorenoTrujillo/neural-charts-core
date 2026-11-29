import type {ChartDiagnostic} from './chart-types.js';
import type {PlanCommand, PlanFrame, PlanObservation} from './plan-types.js';
import type {PlanTemporalAxis} from './temporal-plan-types.js';

interface PlanGanttTaskIdentity {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
  readonly collapsed?: boolean;
  /** IDs of predecessor tasks, connected from their finish to this task's start. */
  readonly dependencies?: readonly string[];
  readonly start: number | null;
}

export type PlanGanttTask = PlanGanttTaskIdentity & (
  | Readonly<{milestone: true; end?: null; completed?: never}>
  | Readonly<{milestone?: false; end: number | null; completed?: number | null}>
);

export interface PlanGanttSpec {
  readonly family: 'gantt';
  readonly title: string;
  readonly description?: string;
  readonly axes: Readonly<{x: PlanTemporalAxis}>;
  readonly tasks: readonly PlanGanttTask[];
  readonly color?: string;
}

export interface PlanGanttTaskSummary {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
  readonly depth: number;
  readonly hasChildren: boolean;
  readonly collapsed: boolean;
  readonly dependencies: readonly string[];
  /** Hierarchy and series visibility, independent of the horizontal window. */
  readonly visible: boolean;
  readonly missing: boolean;
  readonly start: number | null;
  readonly end: number | null;
  readonly completed?: number | null;
  readonly milestone: boolean;
}

export interface PlanGanttDependency {
  readonly fromId: string;
  readonly toId: string;
  /** Plot-space orthogonal connector followed by an open arrowhead. */
  readonly commands: readonly PlanCommand[];
}

/** Vertical row selection. The renderer supplies the first visible row when scrolling. */
export interface PlanGanttOptions {
  readonly rowHeight?: number;
  readonly firstRow?: number;
}

export interface PlanGanttRows {
  readonly first: number;
  readonly count: number;
  readonly total: number;
  readonly rowHeight: number;
}

export interface PlanGanttFrame extends Omit<PlanFrame, 'family' | 'ganttTasks' | 'ganttDependencies' | 'observations'> {
  readonly family: 'gantt';
  readonly ganttTasks: readonly PlanGanttTaskSummary[];
  readonly ganttDependencies: readonly PlanGanttDependency[];
  readonly observations: readonly (PlanObservation & {readonly gantt: PlanGanttTaskSummary})[];
}

export type PlanGanttResult = Readonly<{status: 'ok' | 'empty'; frame: PlanGanttFrame}>
  | Readonly<{status: 'invalid'; diagnostic: ChartDiagnostic}>;
