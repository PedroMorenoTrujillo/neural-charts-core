import type {GaugeTarget} from './gauge-types.js';

export interface PlanGaugeReading {
  readonly id:string;
  readonly label:string;
  readonly value:number|null;
  readonly domain:readonly [number, number];
  readonly unit?:string;
  readonly target?:GaugeTarget;
}

export interface PlanGaugeCompositionSpec {
  readonly family:'gauge';
  readonly title:string;
  readonly description?:string;
  readonly preset?:'arc'|'ring';
  readonly readings:readonly PlanGaugeReading[];
  readonly value?:never;
  readonly domain?:never;
  readonly unit?:never;
  readonly color?:never;
  readonly bands?:never;
  readonly target?:never;
}

export interface PlanGaugeReadingStyle {
  readonly id:string;
  /** Thickness as a fraction of the available radial slot in a solid gauge. */
  readonly thickness?:number;
  readonly ends?:'square'|'round';
  /** Requested needle scale density. Zero hides this scale. */
  readonly tickCount?:number;
  /** Needle length as a fraction of the shared dial radius. */
  readonly radiusRatio?:number;
  readonly trackColor?:string;
  readonly targetColor?:string;
}

export interface PlanGaugeReadingFrame extends PlanGaugeReading {
  readonly color:string;
  readonly hidden:boolean;
  readonly state:'missing'|'under'|'within'|'over';
  readonly targetOutside:boolean;
  /** Angle in radians in the shared gauge coordinate system. */
  readonly angle:number|null;
  readonly ticks:readonly Readonly<{value:number;x:number;y:number}>[];
}

export interface PlanGaugeCompositionFrame {
  readonly style:'solid'|'needle';
  readonly cx:number;
  readonly cy:number;
  readonly radius:number;
  readonly startAngle:number;
  readonly endAngle:number;
  readonly readoutTop:number;
  readonly readings:readonly PlanGaugeReadingFrame[];
}
