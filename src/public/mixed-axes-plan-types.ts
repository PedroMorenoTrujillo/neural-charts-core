import type {LineYAxis} from './line-types.js';

/** An extra independent value scale for a mixed Cartesian chart. */
export interface PlanAdditionalYAxis {
  readonly id: string;
  readonly axis: LineYAxis;
  readonly side?: 'left' | 'right';
}

export interface PlanMixedYAxisFrame{readonly domain:readonly[number,number]|null;readonly displayed:readonly[number,number]|null;readonly reversed:boolean;}

/** Geometry and series membership of an additional value scale. */
export interface PlanAdditionalYAxisFrame extends PlanMixedYAxisFrame {
  readonly id: string;
  readonly side: 'left' | 'right';
  readonly title: string;
  readonly seriesIds: readonly string[];
  readonly grid: readonly Readonly<{y: number; label: string; value: number; type: 'number'}>[];
}
/** Shared category positions and independent value scales; original source values are never normalized. */
export interface PlanMixedAxesLayout{
  readonly mode:'dual-y';
  readonly primary:PlanMixedYAxisFrame;
  readonly secondary:PlanMixedYAxisFrame;
  readonly series:readonly Readonly<{id:string;yAxis:'primary'|'secondary'}>[];
}
