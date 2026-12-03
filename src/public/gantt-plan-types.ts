import type {ChartDiagnostic} from './chart-types.js';
import type {PlanCommand, PlanFrame, PlanObservation} from './plan-types.js';
import type {PlanTemporalAxis} from './temporal-plan-types.js';

interface PlanGanttTaskIdentity {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
  /** ID of a resource declared on this schedule. */
  readonly resourceId?: string;
  readonly collapsed?: boolean;
  /** Predecessors connected from their finish to this task's start. */
  readonly dependencies?: readonly (string | PlanGanttPredecessor)[];
}

export type PlanGanttTask = PlanGanttTaskIdentity & (
  | Readonly<{milestone: true; start: number | null; end?: null; completed?: never; summary?: never}>
  | Readonly<{milestone?: false; start: number | null; end: number | null; completed?: number | null; summary?: never}>
  | Readonly<{milestone?: false; summary: 'children'; start?: never; end?: never; completed?: number | null}>
);

export interface PlanGanttSpec {
  readonly family: 'gantt';
  readonly title: string;
  readonly description?: string;
  readonly axes: Readonly<{x: PlanTemporalAxis}>;
  readonly tasks: readonly PlanGanttTask[];
  readonly resources?: readonly PlanGanttResource[];
  readonly color?: string;
}

export interface PlanGanttResource {
  readonly id: string;
  readonly label: string;
}

export type PlanGanttConnectorMarker = 'none' | 'arrow' | 'diamond' | 'circle';

export interface PlanGanttConnectorOptions {
  readonly routing?: 'orthogonal' | 'straight';
  readonly color?: string;
  readonly width?: number;
  readonly dash?: 'solid' | 'dashed' | 'dotted';
  readonly cornerRadius?: number;
  readonly startMarker?: PlanGanttConnectorMarker;
  readonly endMarker?: PlanGanttConnectorMarker;
}

export interface PlanGanttPredecessor extends PlanGanttConnectorOptions {
  readonly from: string;
}

export interface PlanGanttTaskSummary {
  readonly id: string;
  readonly label: string;
  readonly parentId?: string;
  readonly resourceId?: string;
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
  readonly dateSource?: 'children';
}

export interface PlanGanttDependency {
  readonly fromId: string;
  readonly toId: string;
  /** Plot-space path for the connector and its markers. */
  readonly commands: readonly PlanCommand[];
  readonly style?: Readonly<Pick<PlanGanttConnectorOptions, 'color' | 'width' | 'dash'>>;
}

/** Vertical row selection. The renderer supplies the first visible row when scrolling. */
export interface PlanGanttOptions {
  readonly rowHeight?: number;
  /** Use auto to fill the row, or set a fraction from 0.1 to 1. */
  readonly barHeightRatio?: 'auto' | number;
  readonly firstRow?: number;
  /** Use one row per task or share rows by resource. Defaults to resource when declared. */
  readonly groupBy?: 'task' | 'resource';
  /** Display time horizontally (default) or vertically. Viewport X always represents time. */
  readonly orientation?: 'horizontal' | 'vertical';
  readonly connectors?: PlanGanttConnectorOptions;
}

export interface PlanGanttRows {
  readonly first: number;
  readonly count: number;
  readonly total: number;
  readonly rowHeight: number;
  readonly groupBy?: 'resource';
  readonly orientation?: 'vertical';
}

export interface PlanGanttFrame extends Omit<PlanFrame, 'family' | 'ganttTasks' | 'ganttDependencies' | 'observations'> {
  readonly family: 'gantt';
  readonly ganttTasks: readonly PlanGanttTaskSummary[];
  readonly ganttDependencies: readonly PlanGanttDependency[];
  readonly observations: readonly (PlanObservation & {readonly gantt: PlanGanttTaskSummary})[];
}

export type PlanGanttResult = Readonly<{status: 'ok' | 'empty'; frame: PlanGanttFrame}>
  | Readonly<{status: 'invalid'; diagnostic: ChartDiagnostic}>;
