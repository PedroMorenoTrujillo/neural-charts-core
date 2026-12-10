import type {MixedChartSpec} from './mixed-types.js';
import type {PlanAdditionalYAxis,PlanCommand,PlanMixedMultiAxisSeries,PlanRangeSeries} from './plan-types.js';
export interface PlanMixedRangeSeries extends PlanRangeSeries<string>{
 readonly type:'arearange'|'areasplinerange';readonly yAxis?:never;
}
export type PlanMixedRangeLineSeries=Extract<MixedChartSpec['series'][number],Readonly<{type:'line'|'area'}>>&Readonly<{type:'line';yAxis?:'primary'}>;
/** One category frame and one original-value scale for supplied ranges and lines. */
export interface PlanMixedRangeSpec{
 readonly family:'mixed';readonly title:string;readonly description?:string;
 readonly axes:MixedChartSpec['axes']&Readonly<{secondaryY?:never;additionalY?:never}>;
 readonly series:readonly (PlanMixedRangeSeries|PlanMixedRangeLineSeries)[];
 readonly groupGap?:never;readonly barGap?:never;readonly maxBarWidth?:never;
}
export interface PlanMixedErrorbarSeries extends PlanRangeSeries<string>{
 readonly type:'errorbar';
 /** Align to this scalar series' column when it is visible. */
 readonly linkedTo?:string;
 /** Inherits the linked series' axis. Uses the primary axis when unlinked. */
 readonly yAxis?:string;
}
export interface PlanMixedErrorbarSpec extends Pick<PlanMixedRangeSpec,'family'|'title'|'description'>{
 readonly axes:MixedChartSpec['axes']&Readonly<{secondaryY?:MixedChartSpec['axes']['y'];additionalY?:readonly PlanAdditionalYAxis[]}>;
 readonly series:readonly (PlanMixedErrorbarSeries|PlanMixedMultiAxisSeries)[];
 readonly groupGap?:number;readonly barGap?:number;readonly maxBarWidth?:number;
 /** Fraction of the linked column or category band width, from zero to one. */
 readonly capWidth?:number;
}
export interface PlanMixedWindPoint {
 readonly id:string;
 readonly x:string;
 /** Wind speed in m/s. Null is a gap. */
 readonly value:number|null;
 /** Degrees clockwise from north. Null means direction unavailable. */
 readonly direction:number|null;
}
export interface PlanMixedWindSeries {
 readonly type:'windbarb';
 readonly id:string;readonly name:string;readonly color?:string;
 readonly yAxis?:string;
 readonly data:readonly PlanMixedWindPoint[];
}
export interface PlanMixedWindSpec extends Omit<PlanMixedErrorbarSpec,'series'> {
 readonly series:readonly (PlanMixedWindSeries|PlanMixedErrorbarSpec['series'][number])[];
}
export type PlanMixedRangesLayout = Readonly<{
  mode:'range-line';
  series:readonly Readonly<{id:string;type:'line'|'arearange'|'areasplinerange'}>[];
}>;
/** Identifies the scalar and uncertainty layers of a mixed error-bar frame. */
export type PlanMixedErrorbarLayout = Readonly<{
  mode:'errorbar';
  series:readonly Readonly<{id:string;type:'line'|'area'|'column'|'errorbar'}>[];
}>;
export interface PlanMixedErrorbarGlyph{
 readonly commands:readonly PlanCommand[];
}
