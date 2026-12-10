import type {PlanColorAxisSpec} from './color-axis-types.js';
import type {PlanCommand} from './plan-types.js';

export interface PlanStellarBubble {
  readonly id: string;
  readonly label: string;
  /** Degrees clockwise from the top. Whole turns are equivalent. */
  readonly angle: number;
  readonly distance: number;
  /** Non-negative quantity encoded by the area of the bubble. Zero is omitted. */
  readonly size: number;
  readonly colorValue?: number | null;
}

export interface PlanStellarSlice {
  readonly id: string;
  readonly label: string;
  readonly value: number;
}

export type PlanStellarSeries = Readonly<{id: string; name: string; color?: string}> &
  (Readonly<{type: 'bubbles'; data: readonly PlanStellarBubble[]}> |
   Readonly<{type: 'ring'; data: readonly PlanStellarSlice[]}>);

export interface PlanStellarLayout {
  /** Outer ring radius as a fraction of the plot radius. */
  readonly centerRatio?: number;
  /** Hole radius as a fraction of the ring. Zero produces a pie. */
  readonly holeRatio?: number;
  readonly centerLabel?: string;
  readonly centerDetail?: string;
  /** Minimum and maximum visual bubble radii, in logical pixels. */
  readonly bubbleRadii?: readonly [number, number];
  /** Number of outer radial grid intervals. */
  readonly ringCount?: number;
}

export interface PlanStellarSpec {
  readonly family: 'stellar';
  readonly title: string;
  readonly description?: string;
  readonly series: readonly PlanStellarSeries[];
  /** Explicit distance domain. Points outside it remain in source exports. */
  readonly radialDomain?: readonly [number, number];
  readonly colorAxis?: PlanColorAxisSpec;
  readonly stellarLayout?: PlanStellarLayout;
}

export type PlanStellarValue =
  | Readonly<{type: 'bubble'; angle: number; colorValue?: number | null}>
  | Readonly<{type: 'slice'; share: number}>;

export interface PlanStellarFrame {
  readonly domain: readonly [number, number];
  readonly center: Readonly<{
    x: number;
    y: number;
    holeRadius: number;
    label?: string;
    detail?: string;
    seriesId?: string;
    slices: readonly Readonly<{pointId: string; commands: readonly PlanCommand[]}>[];
  }>;
}
