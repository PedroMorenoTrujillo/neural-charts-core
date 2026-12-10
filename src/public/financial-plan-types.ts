/** OHLC and indicators are calculation capabilities, shared by all renderers. */
export const financialFamilies = ['abands','ad','ao','apo','aroon','aroonoscillator','atr','bb','candlestick','cci','chaikin','cmf','cmo','dema','disparityindex','dmi','dpo','ema','flags','heikinashi','hlc','hollowcandlestick','ikh','keltnerchannels','klinger','linearregression','linearregressionangle','linearregressionintercept','linearregressionslope','macd','mfi','momentum','natr','obv','ohlc','pc','pivotpoints','pointandfigure','ppo','priceenvelopes','psar','renko','roc','rsi','slowstochastic','sma','stochastic','supertrend','tema','trendline','trix','vbp','vwap','williamsr','wma','zigzag'] as const;
export type PlanFinancialFamily = typeof financialFamilies[number];
export interface PlanFinancialPoint { readonly id:string;readonly x:number;readonly open:number|null;readonly high:number|null;readonly low:number|null;readonly close:number|null;readonly volume?:number|null;readonly title?:string;readonly text?:string; }
export interface PlanFinancialSeries { readonly id:string;readonly name:string;readonly color?:string;readonly data:readonly PlanFinancialPoint[]; }
export interface PlanFinancialOverlay {
  readonly id:string;
  readonly name:string;
  readonly kind:'sma'|'ema'|'wma';
  readonly sourceSeriesId:string;
  readonly period:number;
  /** Source price used for the average. Defaults to the close of each session. */
  readonly index?:PlanFinancialParameters['index'];
  readonly color?:string;
}
export interface PlanFinancialParameters {readonly period?:number;readonly shortPeriod?:number;readonly longPeriod?:number;readonly signalPeriod?:number;readonly multiplier?:number;readonly deviation?:number;readonly boxSize?:number;readonly reversal?:number;readonly threshold?:number;readonly index?:'open'|'high'|'low'|'close';readonly xUnit?:number;readonly window?:'rolling'|'blocks'|'cumulative';readonly alignment?:'centered'|'trailing';readonly regressionBasis?:'time'|'session';readonly forceStart?:'first-session'|'first-change';readonly signalAverage?:'simple'|'exponential';readonly atrSeed?:'first-window'|'prior-ranges';readonly warmup?:number;readonly directionalIndex?:'plus'|'dx';readonly cloudAlignment?:'period'|'completed-session';readonly pivotPlacement?:'following-sessions'|'window-close';readonly swingSource?:'price'|'high-low';readonly sarInitialization?:'first-session'|'two-sessions';}
export const financialParameterKeys:Readonly<Record<PlanFinancialFamily,readonly(keyof PlanFinancialParameters)[]>>={
  abands:['period'],ad:[],ao:['shortPeriod','longPeriod'],apo:['shortPeriod','longPeriod','index'],aroon:['period'],aroonoscillator:['period'],atr:['period','atrSeed'],bb:['period','deviation','index'],candlestick:[],cci:['period'],chaikin:['shortPeriod','longPeriod','warmup'],cmf:['period'],cmo:['period','index'],dema:['period','index'],disparityindex:['period','index'],dmi:['period','directionalIndex'],dpo:['period','index','alignment'],ema:['period','index'],flags:[],heikinashi:[],hlc:[],hollowcandlestick:[],ikh:['period','shortPeriod','longPeriod','cloudAlignment'],keltnerchannels:['period','shortPeriod','multiplier','index'],klinger:['shortPeriod','longPeriod','signalPeriod','forceStart','signalAverage'],linearregression:['period','index','xUnit'],linearregressionangle:['period','index','xUnit'],linearregressionintercept:['period','index','xUnit'],linearregressionslope:['period','index','xUnit'],macd:['shortPeriod','longPeriod','signalPeriod','index'],mfi:['period'],momentum:['period','index'],natr:['period','atrSeed'],obv:[],ohlc:[],pc:['period'],pivotpoints:['period','pivotPlacement'],pointandfigure:['boxSize','reversal'],ppo:['shortPeriod','longPeriod','index'],priceenvelopes:['period','deviation','index'],psar:['sarInitialization'],renko:['boxSize'],roc:['period','index'],rsi:['period','index'],slowstochastic:['period','shortPeriod','signalPeriod'],sma:['period','index'],stochastic:['period','signalPeriod'],supertrend:['period','multiplier','atrSeed'],tema:['period','index'],trendline:['regressionBasis','index','xUnit'],trix:['period','index'],vbp:['period'],vwap:['period','window'],williamsr:['period'],wma:['period','index'],zigzag:['threshold','index','swingSource']
};
export type PlanFinancialXAxis=Omit<import('./line-types.js').LineContinuousXAxis,'type'>&(
  | Readonly<{type:'time';breaks?:readonly import('../plan/financial-time-scale.js').FinancialTimeRange[]}>
  | Readonly<{type:'linear';breaks?:never}>
);
export interface PlanFinancialSpec {readonly family:PlanFinancialFamily;readonly title:string;readonly description?:string;readonly axes:Readonly<{x:PlanFinancialXAxis;y:import('./line-types.js').LineYAxis}>;readonly series:readonly PlanFinancialSeries[];readonly parameters?:PlanFinancialParameters;
 /** Desired candle body width in pixels, clamped to the available space. */
 readonly candleWidth?:number;
 /** Maximum candle body width in pixels. */
 readonly maxCandleWidth?:number;
 /** Scale the candle body width by its original volume. Defaults to equal. */
 readonly candleWidthBy?:'equal'|'volume';
 /** Moving averages that use the same axes and close prices as their source series. */
 readonly financialOverlays?:readonly PlanFinancialOverlay[];
}
export interface PlanFinancialValue {readonly open:number|null;readonly high:number|null;readonly low:number|null;readonly close:number|null;readonly volume?:number|null;readonly components?:Readonly<Record<string,number|null>>;readonly originalId?:string;}
export interface PlanFinancialPart {readonly key:string;readonly commands?:readonly import('./plan-types.js').PlanCommand[];readonly bars?:readonly import('./plan-types.js').PlanBar[];readonly fill?:boolean;readonly opacity?:number;readonly dash?:'solid'|'dashed'|'dotted';}
