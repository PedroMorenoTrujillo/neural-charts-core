import type {PlanContourSpec,PlanContourValue,PlanContourLayout} from './contour-types.js';
import type {PlanFinancialSpec,PlanFinancialValue,PlanFinancialPart} from './financial-plan-types.js';
import type {PlanStackGroup,PlanStackGroupsLayout} from './stack-group-plan-types.js';
import type {PlanAdditionalYAxis,PlanAdditionalYAxisFrame,PlanMixedAxesLayout} from './mixed-axes-plan-types.js';
export type {PlanAdditionalYAxis,PlanAdditionalYAxisFrame,PlanMixedYAxisFrame,PlanMixedAxesLayout} from './mixed-axes-plan-types.js';
export type {PlanStackGroup,PlanStackGroupsLayout} from './stack-group-plan-types.js';
import type {PlanTilemapSpec,PlanTilemapValue,PlanTilemapSummary,PlanTilemapLayout} from './tilemap-types.js';
import type {PlanColorAxisFrame,PlanContinuousColorAxisSpec,PlanValueColor} from './color-axis-types.js';
import type {PlanOrganizationChildrenLayout,PlanTreeNodeShape} from './hierarchy-layout-plan-types.js';
import type {PlanCellPaint} from './cell-types.js';
import type {PlanPictorialSpec,PlanPictorialGlyph,PlanPictorialFill,PlanPictorialValue,PlanPictorialSummary,PlanPictorialLayoutSummary,PlanCompoundPolygonHit} from './pictorial-types.js';
import type {PlanVennSpec,PlanVennValue,PlanVennSummary,PlanVennLayout} from './venn-types.js';
import type {PlanHeatmapSpec,PlanHeatmapValue,PlanHeatmapSummary,PlanHeatmapLayout} from './heatmap-plan-types.js';
import type {PlanWordCloudSpec,PlanWordCloudTextInput,PlanWordCloudTextGlyph,PlanWordCloudSummary,PlanWordCloudLayout} from './wordcloud-types.js';
import type {PlanRelationshipSpec,PlanRelationshipMetadata} from './relationship-types.js';
import type {PlanBulletSpec,PlanBulletValue,PlanBulletSummary,PlanBulletBandGeometry,PlanBulletTargetGeometry} from './bullet-plan-types.js';
import type {PlanVariwideSpec,PlanVariwideValue,PlanVariwideCategoryBand,PlanVariwideSummary} from './variwide-plan-types.js';
import type {PlanXRangeSpec,PlanIntervalValue,PlanIntervalSummary} from './xrange-plan-types.js';
import type {PlanGanttDependency,PlanGanttSpec,PlanGanttTaskSummary} from './gantt-plan-types.js';
import type {PlanTimelineSpec,PlanTimelineEvent,PlanTimelineSummary} from './timeline-plan-types.js';
import type {AreaChartSpec} from './area-types.js';
import type {SplineChartSpec} from './spline-types.js';
import type {MixedChartSpec} from './mixed-types.js';
import type {LineChartSpec} from './line-types.js';
import type {ColumnChartSpec} from './column-types.js';
import type {ChartDiagnostic} from './chart-types.js';
import type {PieChartSpec,DonutChartSpec} from './radial-types.js';
import type {GaugeChartSpec} from './gauge-types.js';
import type {ScatterChartSpec} from './scatter-types.js';
import type {NumericAxis} from './scatter-types.js';
import type {ChartViewportValue,ChartNumericWindow} from './viewport-types.js';

/** DOM-free planning inputs. Presentation and controller state belong to the host. */
type LineInput<T = LineChartSpec> = T extends LineChartSpec
  ? Pick<T, 'family' | 'title' | 'description' | 'axes' | 'series'> : never;
export type PlanLineSpec = LineInput;
/** Weighted acyclic flows. Node/link IDs are unique across the whole diagram. */
export interface PlanSankeyNode {readonly id:string;readonly label:string;readonly groupId?:string;}
export interface PlanSankeyLink {readonly id:string;readonly from:string;readonly to:string;readonly value:number|null;}
export interface PlanSankeySpec {
  readonly family:'sankey';readonly title:string;readonly description?:string;
  readonly nodes:readonly PlanSankeyNode[];readonly links:readonly PlanSankeyLink[];
  readonly groups?:readonly PlanHierarchyGroup[];
  readonly orientation?:'horizontal'|'vertical';readonly nodeWidth?:number;readonly nodePadding?:number;
}
type OrderedInput<T>=T extends {family:unknown;title:string;description?:string;axes:unknown;series:unknown}?Pick<T,'family'|'title'|'description'|'axes'|'series'>:never;
export type PlanAreaSpec=OrderedInput<AreaChartSpec>;
export type PlanSplineSpec=OrderedInput<SplineChartSpec>;
export type PlanAreaSplineSpec=PlanSplineSpec extends infer T?T extends {family:'spline'}?Omit<T,'family'>&Readonly<{family:'areaspline'}>:never:never;
export type PlanStreamgraphSpec=PlanAreaSpec extends infer T?T extends {series:readonly(infer S)[]}?Omit<T,'family'|'series'>&Readonly<{family:'streamgraph';series:readonly Pick<S,Extract<keyof S,'id'|'name'|'color'|'data'>>[]}>:never:never;
export interface PlanRangePoint<TX=string|number>{readonly id:string;readonly x:TX;readonly low:number|null;readonly high:number|null;}
export interface PlanRangeSeries<TX=string|number>{readonly id:string;readonly name:string;readonly color?:string;readonly data:readonly PlanRangePoint<TX>[];}
type RangeInput<F extends 'arearange'|'areasplinerange'|'columnrange'>=PlanLineSpec extends infer T?T extends {axes:infer A;series:readonly {data:readonly {x:infer X}[]}[]}?Readonly<{family:F;title:string;description?:string;axes:A;series:readonly PlanRangeSeries<X>[]}> & (F extends 'columnrange'?Readonly<{groupGap?:number;barGap?:number;maxBarWidth?:number;orientation?:'vertical'|'horizontal'}>:Readonly<{groupGap?:never;barGap?:never;maxBarWidth?:never;orientation?:never}>):never:never;
export type PlanRangeSpec=RangeInput<'arearange'>|RangeInput<'areasplinerange'>|RangeInput<'columnrange'>;
export interface PlanBoxplotPoint<TX=string|number>{readonly id:string;readonly x:TX;readonly minimum:number|null;readonly q1:number|null;readonly median:number|null;readonly q3:number|null;readonly maximum:number|null;}
export interface PlanBoxplotSeries<TX=string|number>{readonly id:string;readonly name:string;readonly color?:string;readonly data:readonly PlanBoxplotPoint<TX>[];}
export type PlanErrorbarPoint<TX=string|number>=PlanRangePoint<TX>;
export type PlanErrorbarSeries<TX=string|number>=PlanRangeSeries<TX>;
type StatisticalRangeInput<F extends 'boxplot'|'errorbar'>=PlanLineSpec extends infer T?T extends {axes:infer A;series:readonly {data:readonly {x:infer X}[]}[]}?Readonly<{family:F;title:string;description?:string;axes:A;series:F extends 'boxplot'?readonly PlanBoxplotSeries<X>[]:readonly PlanErrorbarSeries<X>[];groupGap?:number;barGap?:number;maxBarWidth?:number}> & (F extends 'boxplot'?Readonly<{whiskerWidth?:number;capWidth?:never}>:Readonly<{capWidth?:number;whiskerWidth?:never}>):never:never;
export type PlanBoxplotSpec=StatisticalRangeInput<'boxplot'>;
export type PlanErrorbarSpec=StatisticalRangeInput<'errorbar'>;
type ScalarComparisonInput<F extends 'lollipop'|'columnpyramid'>=PlanLineSpec extends infer T?T extends {axes:infer A;series:readonly(infer S)[]}?Readonly<{family:F;title:string;description?:string;axes:A;series:readonly Pick<S,Extract<keyof S,'id'|'name'|'color'|'data'>>[];groupGap?:number;barGap?:number;maxBarWidth?:number}>&(F extends 'lollipop'?Readonly<{markerRadius?:number}>:Readonly<{markerRadius?:never}>):never:never;
export type PlanLollipopSpec=ScalarComparisonInput<'lollipop'>;
export type PlanColumnPyramidSpec=ScalarComparisonInput<'columnpyramid'>;
export type PlanDumbbellSpec=RangeInput<'columnrange'> extends infer T?T extends {family:'columnrange'}?Omit<T,'family'>&Readonly<{family:'dumbbell';markerRadius?:number}>:never:never;
export interface PlanVariablePiePoint{readonly id:string;readonly label:string;readonly value:number;readonly z:number;readonly color?:string;}
export interface PlanVariablePieSpec{readonly family:'variablepie';readonly title:string;readonly description?:string;readonly data:readonly PlanVariablePiePoint[];readonly zDomain?:readonly[number,number];readonly minRadiusRatio?:number;readonly radiusScale?:'area'|'radius';}
export interface PlanItemPoint{readonly id:string;readonly label:string;readonly value:number;readonly color?:string;}
export interface PlanItemSpec{readonly family:'item';readonly title:string;readonly description?:string;readonly data:readonly PlanItemPoint[];readonly columns?:number;}
type PolygonInput=PlanLineSpec extends infer T?T extends {axes:infer A;series:readonly {data:readonly {x:infer X}[]}[]}?X extends number?Readonly<{family:'polygon';title:string;description?:string;axes:A;series:readonly Readonly<{id:string;name:string;color?:string;data:readonly Readonly<{id:string;x:number;y:number}>[]}>[]}>:never:never:never;
export type PlanPolygonSpec=PolygonInput;
export interface PlanSunburstSpec{readonly family:'sunburst';readonly title:string;readonly description?:string;readonly root:PlanTreemapNode;}
export interface PlanHierarchyNode{readonly id:string;readonly label:string;readonly groupId?:string;}
/** Position in normalized plot coordinates, measured from the top left. */
export interface PlanNetworkPosition{readonly x:number;readonly y:number;}
export interface PlanNetworkNode extends PlanHierarchyNode{
  readonly position?:PlanNetworkPosition;
  /** Stage from 0 to 31. Assign a layer to every node for stable columns. */
  readonly layer?:number;
}
export interface PlanTreegraphNode extends PlanHierarchyNode{readonly shape?:PlanTreeNodeShape;}
export interface PlanOrganizationNode extends PlanHierarchyNode{readonly childrenLayout?:PlanOrganizationChildrenLayout;}
export interface PlanHierarchyLink{readonly id:string;readonly from:string;readonly to:string;}
export interface PlanHierarchyGroup{readonly id:string;readonly label:string;}
interface NodeGraphInput<F extends 'treegraph'|'organization'|'networkgraph',Node extends PlanHierarchyNode=PlanHierarchyNode>{readonly family:F;readonly title:string;readonly description?:string;readonly nodes:readonly Node[];readonly links:readonly PlanHierarchyLink[];readonly groups?:readonly PlanHierarchyGroup[];}
export type PlanTreegraphSpec=NodeGraphInput<'treegraph',PlanTreegraphNode>;
export type PlanOrganizationSpec=NodeGraphInput<'organization',PlanOrganizationNode>;
export type PlanNodeGraphSpec=PlanTreegraphSpec|PlanOrganizationSpec;
export type PlanNetworkgraphSpec=NodeGraphInput<'networkgraph',PlanNetworkNode>&Readonly<{networkIterations?:number}>;
export interface PlanPackedBubblePoint{readonly id:string;readonly label?:string;readonly value:number|null;}
export interface PlanPackedBubbleSeries{readonly id:string;readonly name:string;readonly color?:string;readonly data:readonly PlanPackedBubblePoint[];}
export interface PlanPackedBubbleSpec{readonly family:'packedbubble';readonly title:string;readonly description?:string;readonly series:readonly PlanPackedBubbleSeries[];readonly splitSeries?:boolean;}
export interface PlanDistributionSampleSeries {
  /** Name used by the legend and by each original observation. */
  readonly name:string;
  readonly color?:string;
}
export interface PlanHistogramSpec{readonly family:'histogram';readonly title:string;readonly description?:string;readonly samples:readonly number[];readonly binCount?:number;readonly sampleSeries?:PlanDistributionSampleSeries;}
export interface PlanBellcurveSpec{readonly family:'bellcurve';readonly title:string;readonly description?:string;readonly samples:readonly number[];readonly intervals?:number;readonly standardDeviations?:number;readonly sampleSeries?:PlanDistributionSampleSeries;}
export interface PlanDistributionSummary{readonly derived:true;readonly sampleCount:number;readonly mean?:number;readonly sampleStandardDeviation?:number;}
type MixedPlanBase=Pick<MixedChartSpec,'family'|'title'|'description'|'groupGap'|'barGap'|'maxBarWidth'>;
export type PlanMixedScalarSeries=MixedChartSpec['series'][number]&Readonly<{yAxis?:'primary'|'secondary'}>;
export type PlanMixedSeries=PlanMixedScalarSeries|import('./mixed-range-plan-types.js').PlanMixedRangeSeries|import('./mixed-range-plan-types.js').PlanMixedErrorbarSeries|PlanMixedNumericSeries;
export type PlanCartesianMixedSpec=MixedPlanBase&(
  |Readonly<{axes:MixedChartSpec['axes']&Readonly<{secondaryY?:never;additionalY?:never}>;series:readonly (MixedChartSpec['series'][number]&Readonly<{yAxis?:'primary'}>)[]}>
  |Readonly<{axes:MixedChartSpec['axes']&Readonly<{secondaryY:MixedChartSpec['axes']['y'];additionalY?:never}>;series:readonly PlanMixedScalarSeries[]}>
  |Readonly<{axes:MixedChartSpec['axes']&Readonly<{secondaryY?:MixedChartSpec['axes']['y'];additionalY:readonly PlanAdditionalYAxis[]}>;series:readonly PlanMixedMultiAxisSeries[]}>
);
export type PlanMixedMultiAxisSeries=MixedChartSpec['series'][number]&Readonly<{yAxis?:string}>;
/** A column spans an explicit interval on the shared numeric X axis. */
export interface PlanMixedIntervalColumnPoint {
  readonly id:string;
  readonly start:number;
  readonly end:number;
  readonly y:number|null;
}
export interface PlanMixedIntervalColumnSeries {
  readonly type:'interval-column';
  readonly id:string;
  readonly name:string;
  readonly color?:string;
  readonly data:readonly PlanMixedIntervalColumnPoint[];
}
export type PlanMixedNumericSeries =
  | (PlanPolygonSpec['series'][number] & Readonly<{type:'polygon';yAxis?:never}>)
  | (PlanScatterSpec['series'][number] & Readonly<{type:'scatter'|'line';yAxis?:never}>)
  | PlanMixedIntervalColumnSeries;
/** Numeric observations, explicit intervals and decorative regions on one shared scale. */
export interface PlanMixedNumericSpec {
  readonly family:'mixed';
  readonly title:string;
  readonly description?:string;
  readonly axes:PlanScatterSpec['axes']&Readonly<{secondaryY?:never;additionalY?:never}>;
  readonly series:readonly PlanMixedNumericSeries[];
}
export interface PlanMixedNumericLayout {
  readonly series:readonly Readonly<{id:string;type:PlanMixedNumericSeries['type']}>[];
}
export type PlanMixedSpec=PlanCartesianMixedSpec|import('./mixed-range-plan-types.js').PlanMixedRangeSpec|import('./mixed-range-plan-types.js').PlanMixedErrorbarSpec|import('./mixed-range-plan-types.js').PlanMixedWindSpec|PlanMixedNumericSpec;
export type PlanTreemapNode<ColorValue extends number|null=never>=Readonly<{id:string;label?:string}>&(
  Readonly<{value:number|null;colorValue?:ColorValue;children?:never}>
  | Readonly<{children:readonly PlanTreemapNode<ColorValue>[];value?:never;colorValue?:never}>
);
/** Continuous fill scale for a metric independent from the leaf area. */
export interface PlanTreemapColorAxisSpec extends PlanContinuousColorAxisSpec {
  /** Source value corresponding to stop 0.5. Requires an explicit domain with the value strictly inside. */
  readonly midpoint?:number;
}
export interface PlanTreemapValue {
  readonly depth:number;
  readonly colorValue?:number|null;
  readonly color?:PlanValueColor;
}
export interface PlanTreemapSpec {readonly family:'treemap';readonly title:string;readonly description?:string;readonly root:PlanTreemapNode<number|null>;readonly colorAxis?:PlanTreemapColorAxisSpec;}
/** Maximum logical pixel displacement per axis, with a stable unsigned 32-bit seed. */
export interface PlanScatterJitter {readonly seed:number;readonly x?:number;readonly y?:number;}
export type PlanScatterSpec=Pick<ScatterChartSpec,'family'|'title'|'description'|'axes'>&{
  /** Draw a trajectory in input order, breaking at absent or clipped points. */
  readonly connectPoints?: boolean;
  readonly jitter?:PlanScatterJitter;
  readonly series:readonly Pick<ScatterChartSpec['series'][number],'id'|'name'|'color'|'data'>[];
};
export type PlanColumnSpec = Pick<ColumnChartSpec, 'family' | 'title' | 'description' | 'axes' | 'series' | 'orientation' | 'groupGap' | 'barGap' | 'maxBarWidth'>;
export type PlanWaterfallPoint=Readonly<{id:string;x:string}>&(Readonly<{type:'delta';value:number}>|Readonly<{type:'subtotal'|'total';value?:never}>);
export interface PlanWaterfallSeries {readonly id:string;readonly name:string;readonly color?:string;readonly data:readonly PlanWaterfallPoint[];}
export type PlanWaterfallSpec=Omit<PlanColumnSpec,'family'|'series'|'orientation'|'barGap'>&Readonly<{family:'waterfall';series:readonly [PlanWaterfallSeries];startValue?:number}>;
export interface PlanFunnelPoint {readonly id:string;readonly label:string;readonly value:number;readonly color?:string;}
export interface PlanFunnelSpec {readonly family:'funnel';readonly title:string;readonly description?:string;readonly data:readonly PlanFunnelPoint[];readonly neckWidth?:number;readonly neckHeight?:number;readonly reversed?:boolean;}
export interface PlanPyramidSpec {readonly family:'pyramid';readonly title:string;readonly description?:string;readonly data:readonly PlanFunnelPoint[];readonly reversed?:boolean;}
export interface PlanParetoSpec {readonly family:'pareto';readonly title:string;readonly description?:string;readonly data:readonly Readonly<{id:string;label:string;value:number}>[];}
export type PlanRadarMark = 'area' | 'line' | 'column' | 'scatter' | 'range' | 'bubble';
export type PlanRadarGridShape = 'polygon' | 'circle';
export interface PlanRadarSeries {
  readonly id: string;
  readonly name: string;
  readonly color?: string;
  /** Radial geometry on the common axes. Defaults to area. */
  readonly mark?: Exclude<PlanRadarMark, 'range' | 'bubble'>;
  readonly data: readonly Readonly<{id:string;x:string;y:number|null}>[];
}
export interface PlanRadarRangeSeries extends Omit<PlanRadarSeries, 'mark' | 'data'> {
  readonly mark: 'range';
  readonly data: readonly Readonly<{id:string;x:string;low:number|null;high:number|null}>[];
}
export interface PlanRadarBubbleSeries extends Omit<PlanRadarSeries, 'mark' | 'data'> {
  readonly mark: 'bubble';
  readonly data: readonly Readonly<{id:string;x:string;y:number|null;size:number|null}>[];
}
export type PlanRadarLayer = PlanRadarSeries | PlanRadarRangeSeries | PlanRadarBubbleSeries;
export interface PlanRadarSpec {
  readonly family: 'radar';
  readonly title: string;
  readonly description?: string;
  readonly axes: Readonly<{x:Readonly<{type:'category';values:readonly Readonly<{id:string;label?:string}>[];title?:string}>;y:Readonly<{type:'linear';domain?:readonly[number,number];title?:string;nice?:boolean;ticks?:Readonly<{targetCount?:number}>}>}>;
  readonly series: readonly PlanRadarLayer[];
  /** Ring geometry. Defaults to polygon. */
  readonly polarGrid?: PlanRadarGridShape;
  /** Fraction of each angular interval left around the column group, from 0 to 0.9. Defaults to 0.2. */
  readonly gapRatio?: number;
  /** Minimum and maximum rendered radii of nonzero bubbles, in pixels. Defaults to [2, 14]. */
  readonly polarBubbleRadii?: readonly [number, number];
}
export interface PlanRadarColumn {
  readonly pointId: string;
  readonly commands: readonly PlanCommand[];
  readonly strokeOnly?: true;
}
export interface PlanPolarSpec {readonly family:'polar';readonly title:string;readonly description?:string;readonly data:PlanPieSpec['data'];readonly domain?:readonly[number,number];readonly radiusScale?:'linear'|'area';}
export interface PlanPolarGrid {readonly cx:number;readonly cy:number;readonly radius:number;readonly rings:readonly Readonly<{radius:number;label:string;commands?:readonly PlanCommand[]}>[];readonly spokes:readonly Readonly<{id:string;x:number;y:number;label:string}>[];}
export type PlanPieSpec = Pick<PieChartSpec,'family'|'title'|'description'|'data'>;
export type PlanDonutSpec = Pick<DonutChartSpec,'family'|'title'|'description'|'data'|'holeRatio'>;
export type PlanSingleGaugeSpec = Pick<GaugeChartSpec,'family'|'title'|'description'|'value'|'domain'|'preset'|'unit'|'color'|'bands'|'target'> & Readonly<{readings?:never}>;
export type PlanGaugeSpec = PlanSingleGaugeSpec | import('./gauge-composition-types.js').PlanGaugeCompositionSpec;
export interface PlanBubblePoint {readonly id:string;readonly x:number|null;readonly y:number|null;readonly z:number;readonly spatialZ?:number|null;readonly label?:string;}
export interface PlanBubbleSeries {readonly id:string;readonly name:string;readonly color?:string;readonly data:readonly PlanBubblePoint[];}
export interface PlanBubbleSpec {
  readonly family:'bubble';readonly title:string;readonly description?:string;
  readonly axes:Readonly<{x:NumericAxis;y:NumericAxis}>;
  readonly series:readonly PlanBubbleSeries[];
}
export interface PlanVectorPoint {readonly id:string;readonly x:number|null;readonly y:number|null;readonly dx:number|null;readonly dy:number|null;}
export interface PlanWindbarbPoint {readonly id:string;readonly x:number|null;readonly value:number|null;readonly direction:number|null;}
export interface PlanDirectionalSeries<P> {readonly id:string;readonly name:string;readonly color?:string;readonly data:readonly P[];}
export interface PlanVectorSpec {readonly family:'vector';readonly title:string;readonly description?:string;readonly unit?:string;readonly axes:Readonly<{x:NumericAxis;y:NumericAxis}>;readonly series:readonly PlanDirectionalSeries<PlanVectorPoint>[];}
export interface PlanWindbarbSpec {readonly family:'windbarb';readonly title:string;readonly description?:string;readonly axes:Readonly<{x:NumericAxis;y:NumericAxis}>;readonly series:readonly PlanDirectionalSeries<PlanWindbarbPoint>[];}
import type {PlanWindRoseSpec,PlanRadialBarSpec} from './circular-bar-plan-types.js';
export type {PlanWindRoseSpec,PlanRadialBarSpec} from './circular-bar-plan-types.js';
import type {PlanParallelSpec,PlanParallelValue,PlanParallelLayout} from './parallel-plan-types.js';
export type {PlanParallelSpec,PlanParallelAxis,PlanParallelPoint,PlanParallelSeries,PlanParallelValue,PlanParallelAxisFrame,PlanParallelLayout} from './parallel-plan-types.js';
import type {PlanDendrogramSpec,PlanDendrogramValue,PlanDendrogramLayout} from './dendrogram-plan-types.js';
export type {PlanDendrogramSpec,PlanDendrogramNode,PlanDendrogramValue,PlanDendrogramLayout} from './dendrogram-plan-types.js';
import type {PlanRegressionSpec,PlanRegressionValue,PlanRegressionLayout} from './regression-plan-types.js';
export type {PlanRegressionSpec,PlanRegressionDegree,PlanRegressionDegrees,PlanPolynomialRegressionDegree,PlanPolynomialRegression,PlanRegressionModel,PlanRegressionValue,PlanRegressionLayout} from './regression-plan-types.js';
import type {PlanFanSpec,PlanFanValue,PlanFanLayout} from './fan-plan-types.js';
export type {PlanFanSpec,PlanFanBand,PlanFanInterval,PlanFanPoint,PlanFanValue,PlanFanLayout} from './fan-plan-types.js';
import type {PlanFlameSpec,PlanFlameValue,PlanFlameLayout} from './flame-plan-types.js';
export type {PlanFlameSpec,PlanFlameSpan,PlanFlameValue,PlanFlameLayout} from './flame-plan-types.js';
import type {PlanViolinSpec,PlanViolinValue,PlanViolinLayout} from './violin-plan-types.js';
export type {PlanViolinSpec,PlanViolinSample,PlanViolinGroup,PlanViolinValue,PlanViolinDensity,PlanViolinGroupFrame,PlanViolinLayout} from './violin-plan-types.js';
export type PlanSpec = import('./stellar-plan-types.js').PlanStellarSpec | PlanFinancialSpec | PlanRegressionSpec | PlanFanSpec | PlanViolinSpec | PlanFlameSpec | PlanDendrogramSpec | PlanParallelSpec | PlanWindRoseSpec | PlanRadialBarSpec | PlanHeatmapSpec | PlanVennSpec | PlanContourSpec | PlanTilemapSpec | PlanPictorialSpec | PlanWordCloudSpec | PlanRelationshipSpec | PlanBulletSpec | PlanVariwideSpec | PlanXRangeSpec | PlanGanttSpec | PlanTimelineSpec | PlanSankeySpec | PlanVectorSpec | PlanWindbarbSpec | PlanNetworkgraphSpec | PlanPackedBubbleSpec | PlanSunburstSpec | PlanNodeGraphSpec | PlanVariablePieSpec | PlanItemSpec | PlanPolygonSpec | PlanLollipopSpec | PlanDumbbellSpec | PlanColumnPyramidSpec | PlanBoxplotSpec | PlanErrorbarSpec | PlanStreamgraphSpec | PlanRangeSpec | PlanHistogramSpec | PlanBellcurveSpec | PlanAreaSplineSpec | PlanFunnelSpec | PlanPyramidSpec | PlanParetoSpec | PlanRadarSpec | PlanPolarSpec | PlanWaterfallSpec | PlanTreemapSpec | PlanMixedSpec | PlanAreaSpec | PlanSplineSpec | PlanScatterSpec | PlanLineSpec | PlanColumnSpec | PlanPieSpec | PlanDonutSpec | PlanGaugeSpec | PlanBubbleSpec;
export interface PlanOptions {
  /** Rotate line and area projections into a horizontal value axis. Source axes are unchanged. */
  readonly transposeCartesian?: boolean;
  /** Emit the data-domain projection for supported continuous plots. */
  readonly includeContinuousPlot?: boolean;
  /** Explicit opt-in resource budget. Existing default limits are preserved. */
  readonly capacity?:Readonly<{points?:number;categories?:number}>;
  readonly hierarchy?:import('./hierarchy-layout-plan-types.js').PlanHierarchyLayoutOptions;
  readonly gantt?:import('./gantt-plan-types.js').PlanGanttOptions;
  readonly scales?:import('./log-plan-types.js').PlanScales;
  readonly circular?:import('./circular-plan-types.js').PlanCircularOptions;
  /** Original column series partition; requires sum/percent stacking. */
  readonly stackGroups?:readonly PlanStackGroup[];
  /** Total space in pixels between the negative and positive halves of a horizontal stack. */
  readonly centerGap?: number;
  readonly columnPlacement?:import('./column-placement-types.js').PlanColumnPlacement;
  /** Renderer-only measured-text port, supported by WordCloud. */
  readonly wordcloudText?:PlanWordCloudTextInput;
  readonly width: number;
  readonly height: number;
  readonly hiddenSeriesIds?: readonly string[];
  /** Stacking for area or column data; horizontal columns remain bars. */
  readonly stacking?:'sum'|'percent';
  readonly viewport?:PlanViewportConfig;
  readonly references?:readonly PlanReference[];
  readonly referenceBands?:readonly import('./reference-band-plan-types.js').PlanReferenceBand[];
}
export type PlanReference=
  |Readonly<{id:string;axis:'x';value:string|number;yAxis?:never;valueAxisId?:never}>
  |Readonly<{id:string;axis:'y';value:number;yAxis?:'secondary';valueAxisId?:never}>
  |Readonly<{id:string;axis:'y';value:number;yAxis?:never;valueAxisId:string}>;
export type PlanProjectedReference=Readonly<{id:string;axis:'x'|'y';valueAxis?:'secondary';valueAxisId?:string}>&(
  Readonly<{status:'visible';line:Readonly<{x1:number;y1:number;x2:number;y2:number}>}>
  |Readonly<{status:'outside'|'unavailable';line?:never}>
);
export type PlanViewportValue=ChartViewportValue;
export interface PlanViewportConfig {readonly axes:'x'|'y'|'xy';readonly value?:PlanViewportValue;}
export type PlanViewportAxis=Readonly<{type:'category';ids:readonly string[];edgeSpacing:number}>|Readonly<{type:'linear'|'time';domain:ChartNumericWindow|null;limits?:Readonly<{minSpan:number}>}>|Readonly<{type:'log';base:10;domain:ChartNumericWindow}>;
/** Closed, host-neutral state. No internal scale, callback or DOM reference escapes. */
export interface PlanViewportState {
  /** Removed UTC intervals on the X axis of a discontinuous financial chart. */
  readonly financialTimeBreaks?:readonly import('../plan/financial-time-scale.js').FinancialTimeRange[];
  readonly axes:'x'|'y'|'xy';readonly value:PlanViewportValue;
  readonly bounds:Readonly<{x:PlanViewportAxis;y:PlanViewportAxis}>;
  readonly displayed:Readonly<{x:ChartNumericWindow|null;y:ChartNumericWindow|null}>;
  readonly reversed:Readonly<{x:boolean;y:boolean}>;
  /** Projected data rectangle, for host gesture coordinates; not a value scale. */
  readonly plot?:Readonly<{x:number;y:number;width:number;height:number}>;
}
export type PlanViewportIntent=Readonly<{type:'zoom';factor:number;anchor?:Readonly<{x?:number;y?:number}>}>
  |Readonly<{type:'pan';delta:Readonly<{x?:number;y?:number}>}>
  |Readonly<{type:'transform';factor:number;anchor?:Readonly<{x?:number;y?:number}>;delta?:Readonly<{x?:number;y?:number}>}>
  |Readonly<{type:'reset'}>;
export type PlanViewportResult=Readonly<{status:'ok';value:PlanViewportValue}>|Readonly<{status:'invalid';diagnostic:ChartDiagnostic}>;
export type PlanCommand =
  | Readonly<{type:'M'|'L';x:number;y:number}>
  /** Axis-aligned ellipse; omission of radiusY preserves the circular radius. */
  | Readonly<{type:'A';radius:number;radiusY?:number;largeArc:0|1;sweep:0|1;x:number;y:number}>
  /** Quadratic Bézier in plot-local logical coordinates. */
  | Readonly<{type:'Q';cx:number;cy:number;x:number;y:number}>
  | Readonly<{type:'Z'}>;
export interface PlanBar {readonly pointId?:string;readonly x:number;readonly y:number;readonly width:number;readonly height:number;readonly direction?:'rising'|'falling';readonly hollow?:boolean;}
export interface PlanCircle {readonly pointId?:string;readonly cx:number;readonly cy:number;readonly radius:number;readonly endpoint?:'low'|'high';}
export type PlanHitRegion = Readonly<{type:'polygon';vertices:readonly Readonly<{x:number;y:number}>[]}> | Readonly<{type:'circle';cx:number;cy:number;radius:number}>
  | Readonly<{type:'sector';cx:number;cy:number;radius:number;innerRadius:number;start:number;end:number}>
  | PlanCompoundPolygonHit;
export interface PlanAnnotation {readonly x:number;readonly y:number;readonly text:string;readonly role:'value'|'label';readonly box?:Readonly<{width:number;height:number;seriesId:string;pointId?:string}>;readonly stackTotal?:Readonly<{value:number;sign:'positive'|'negative';percentage?:true}>;}
export interface PlanSeries {
  readonly polarMark?: PlanRadarMark;
  readonly polarColumns?: readonly PlanRadarColumn[];
  readonly parts?:readonly PlanFinancialPart[];
  readonly cells?:readonly PlanCellPaint[];
  readonly pictorialFills?:readonly PlanPictorialFill[];
  readonly textGlyphs?:readonly PlanWordCloudTextGlyph[];
  readonly id:string; readonly name:string; readonly color:string;
  readonly commands?:readonly PlanCommand[];
  readonly areaCommands?:readonly PlanCommand[];
  /** Solid relationship nodes, separate from translucent ribbon areas. */
  readonly nodeCommands?:readonly PlanCommand[];
  readonly bars?:readonly PlanBar[];
  readonly circles?:readonly PlanCircle[];
  readonly fill?:boolean;
}
export interface PlanLegendItem {readonly id:string;readonly name:string;readonly color:string;readonly visible:boolean;}
export interface PlanObservation {
  /** Original depth value of a point in a spatial chart. */
  readonly zValue?: number;
  readonly stellar?:import('./stellar-plan-types.js').PlanStellarValue;
  readonly errorbar?:import('./mixed-range-plan-types.js').PlanMixedErrorbarGlyph;
  readonly financial?:PlanFinancialValue;
  readonly valueAxis?:'primary'|'secondary';
  readonly valueAxisId?:string;
  readonly regression?:PlanRegressionValue;
  readonly fan?:PlanFanValue;
  readonly violin?:PlanViolinValue;
  readonly flame?:PlanFlameValue;
  readonly dendrogram?:PlanDendrogramValue;
  readonly parallel?:PlanParallelValue;
  readonly heatmap?:PlanHeatmapValue;
  readonly venn?:PlanVennValue;
  readonly contour?:PlanContourValue;
  readonly tilemap?:PlanTilemapValue;
  readonly treemap?:PlanTreemapValue;
  readonly pictorial?:PlanPictorialValue;
  readonly interval?:PlanIntervalValue;
  /** Original X bounds of a mixed interval column, before clipping. */
  readonly intervalColumn?:Readonly<{start:number;end:number}>;
  readonly gantt?:PlanGanttTaskSummary;
  readonly event?:PlanTimelineEvent;
  readonly relationship?:PlanRelationshipMetadata;
  readonly bullet?:PlanBulletValue;
  readonly variwide?:PlanVariwideValue;
  readonly sankey?:(Readonly<{type:'node';incoming:number;outgoing:number}>|Readonly<{type:'link';from:string;to:string;fromLabel:string;toLabel:string}>)&Readonly<{geometryOmitted?:true}>;
  readonly vector?:Readonly<{dx:number;dy:number}>;
  readonly wind?:Readonly<{direction:number|null}>;
  readonly yValue?:number;
  readonly node?:Readonly<{incoming:number;outgoing:number}>&(Readonly<{depth:number;directed?:true;shape?:PlanTreeNodeShape}>|Readonly<{directed:false;depth?:never}>);
  readonly stem?:Readonly<{x:number;startY:number;endY:number}>;
  readonly minimumValue?:number;readonly q1Value?:number;readonly medianValue?:number;readonly q3Value?:number;readonly maximumValue?:number;
  readonly lowValue?:number;readonly highValue?:number;
  readonly valueUnit?:'%';
  readonly id:Readonly<{seriesId:string;pointId:string}>;
  readonly label:string;readonly seriesName:string;readonly value:number;
  readonly x:number;readonly y:number;readonly color:string;
  readonly group?:Readonly<{key:string;label:string;coordinate:number}>;
  readonly hit?:PlanHitRegion;
  readonly percentage?:number;readonly xValue?:number;readonly sizeValue?:number;
  readonly subtotal?:boolean;readonly incomplete?:boolean;
  readonly computedKind?:'subtotal'|'total';
}
export interface PlanFrame {
  readonly space?: import('./space-types.js').PlanSpaceFrame;
  readonly cartesianOrientation?:'horizontal';
  readonly stellar?:import('./stellar-plan-types.js').PlanStellarFrame;
  readonly financial?:Readonly<{layout:'price'|'indicator'|'ordinal'|'volume-profile'}>;
  readonly circular?:import('./circular-plan-types.js').PlanCircularFrame;
  readonly gaugeComposition?:import('./gauge-composition-types.js').PlanGaugeCompositionFrame;
  readonly columnRangeOrientation?:'horizontal';
  readonly radialSummary?:import('./circular-plan-types.js').PlanRadialSummary;
  readonly mixedAxes?:PlanMixedAxesLayout;
  readonly additionalYAxes?:readonly PlanAdditionalYAxisFrame[];
  readonly mixedNumeric?:PlanMixedNumericLayout;
  readonly mixedRanges?:import('./mixed-range-plan-types.js').PlanMixedRangesLayout;
  readonly mixedErrorbars?:import('./mixed-range-plan-types.js').PlanMixedErrorbarLayout;
  readonly stackGroups?:PlanStackGroupsLayout;
  readonly heatmapData?:readonly PlanHeatmapSummary[];
  readonly heatmapLayout?:PlanHeatmapLayout;
  readonly vennData?:readonly PlanVennSummary[];
  readonly vennLayout?:PlanVennLayout;
  readonly contour?:PlanContourLayout;
  readonly colorAxis?:PlanColorAxisFrame;
  readonly tilemapData?:readonly PlanTilemapSummary[];
  readonly tilemapLayout?:PlanTilemapLayout;
  readonly pictorialGlyphs?:readonly PlanPictorialGlyph[];
  readonly pictorialData?:readonly PlanPictorialSummary[];
  readonly pictorialLayout?:PlanPictorialLayoutSummary;
  readonly wordcloudData?:readonly PlanWordCloudSummary[];
  readonly wordcloudLayout?:PlanWordCloudLayout;
  readonly bulletData?:readonly PlanBulletSummary[];
  readonly bulletBands?:readonly PlanBulletBandGeometry[];
  readonly bulletTargets?:readonly PlanBulletTargetGeometry[];
  readonly bulletOrientation?:'horizontal'|'vertical';
  readonly bulletGrid?:readonly Readonly<{x1:number;y1:number;x2:number;y2:number}>[];
  readonly categoryBands?:readonly PlanVariwideCategoryBand[];
  readonly variwideData?:readonly PlanVariwideSummary[];
  readonly variwideLayout?:Readonly<{status:'ready'|'no-positive-width';incomplete:boolean}>;
  readonly intervals?:readonly PlanIntervalSummary[];
  readonly ganttTasks?:readonly PlanGanttTaskSummary[];
  readonly ganttRows?:import('./gantt-plan-types.js').PlanGanttRows;
  readonly ganttDependencies?:readonly PlanGanttDependency[];
  readonly events?:readonly PlanTimelineSummary[];
  readonly distribution?:PlanDistributionSummary;
  readonly secondaryGrid?:readonly Readonly<{y:number;label:string;value?:number;type?:'number'|'time'}>[];
  readonly schema:'nc-plan/1';
  readonly family:PlanSpec['family']|'bar';
  readonly title:string;readonly description:string;readonly unit:string;
  readonly width:number;readonly height:number;
  readonly legend:readonly PlanLegendItem[];
  readonly series:readonly PlanSeries[];
  readonly observations:readonly PlanObservation[];
  readonly grid:readonly Readonly<{y:number;label:string;value?:number;type?:'number'|'time'}>[];
  readonly labels:readonly Readonly<{x:number;label:string;value?:number;type?:'number'|'time'}>[];
  readonly yLabels?:readonly Readonly<{id:string;y:number;label:string;value?:number;type?:'number'|'time'}>[];
  readonly annotations?:readonly PlanAnnotation[];
  readonly viewport?:PlanViewportState;
  /** Position and domains of a continuous plot, independent of viewport controls. */
  readonly continuousPlot?:Readonly<{
    x: Readonly<{domain:readonly [number,number]; range:readonly [number,number]; type:'number'|'time'; log?:boolean}>;
    y: Readonly<{domain:readonly [number,number]; range:readonly [number,number]; type:'number'|'time'; log?:boolean}>;
  }>;
  readonly references?:readonly PlanProjectedReference[];
  readonly referenceBands?:readonly import('./reference-band-plan-types.js').PlanProjectedReferenceBand[];
  readonly regression?:PlanRegressionLayout;
  readonly fan?:PlanFanLayout;
  readonly violin?:PlanViolinLayout;
  readonly flame?:PlanFlameLayout;
  readonly dendrogram?:PlanDendrogramLayout;
  readonly parallel?:PlanParallelLayout;
  readonly polarGrid?:PlanPolarGrid;
}
export type PlanResult =
  | Readonly<{status:'ok'|'empty';frame:PlanFrame}>
  | Readonly<{status:'invalid';diagnostic:ChartDiagnostic}>;
