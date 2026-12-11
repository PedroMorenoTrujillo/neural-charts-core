import type {PlanViewportIntent,PlanViewportResult,PlanViewportState} from '../public/plan-types.js';
import {invalid} from '../internal/diagnostics.js';
import {createFinancialTimeScale,isTimeRange,type FinancialTimeRange,type FinancialTimeScale} from './financial-time-scale.js';

/** Positions strictly within a break collapse to the same seam as its two endpoints. */
function boundaryToElapsed(scale:FinancialTimeScale,time:number):number|null {
  const mapped=scale.toElapsed(time);
  if(mapped!==null)return mapped;
  let low=0,high=scale.breaks.length;
  while(low<high){const middle=(low+high)>>>1;if(scale.breaks[middle]![0]<time)low=middle+1;else high=middle;}
  const previous=scale.breaks[low-1];
  return previous&&time<previous[1]?scale.toElapsed(previous[0]):null;
}

export function elapsedFinancialWindow(scale:FinancialTimeScale,window:FinancialTimeRange):FinancialTimeRange|null {
  const start=boundaryToElapsed(scale,window[0]),end=boundaryToElapsed(scale,window[1]);
  return start!==null&&end!==null&&end>start?[start,end]:null;
}

export function rawFinancialWindow(scale:FinancialTimeScale,window:FinancialTimeRange):FinancialTimeRange {
  return [scale.fromElapsed(window[0],'later')!,scale.fromElapsed(window[1],'earlier')!];
}

export function transformFinancialTimeViewport(state:PlanViewportState,intent:PlanViewportIntent,
  transform:(state:PlanViewportState,intent:PlanViewportIntent)=>PlanViewportResult):PlanViewportResult {
  const {financialTimeBreaks,...continuous}=state, axis=state.bounds.x, display=state.displayed.x;
  if(axis?.type!=='time'||!isTimeRange(axis.domain)||!isTimeRange(display)||!financialTimeBreaks?.length||
      financialTimeBreaks.length>512||!financialTimeBreaks.every(isTimeRange)){
    return invalid('INVALID_CONFIG','BAD_FINANCIAL_TIME_VIEWPORT','viewport.financialTimeBreaks');
  }
  const scale=createFinancialTimeScale(axis.domain,financialTimeBreaks),elapsed=elapsedFinancialWindow(scale,display);
  const window=state.value.x,active=window!==undefined&&isTimeRange(window)?elapsedFinancialWindow(scale,window):null;
  if(!elapsed||window!==undefined&&!active)return invalid('INVALID_CONFIG','EMPTY_FINANCIAL_TIME_WINDOW','viewport.x');
  const transformed=transform({...continuous,bounds:{...state.bounds,x:{type:'time',domain:[0,scale.duration],
    ...(axis.limits?{limits:{minSpan:Math.min(axis.limits.minSpan,scale.duration)}}:{})}},
    displayed:{...state.displayed,x:elapsed},value:{...state.value,...(active?{x:active}:{})}},intent);
  if(transformed.status==='invalid'||transformed.value.x===undefined)return transformed;
  if(!isTimeRange(transformed.value.x))return invalid('INVALID_CONFIG','BAD_FINANCIAL_TIME_VIEWPORT','viewport.x');
  return {status:'ok',value:{...transformed.value,x:rawFinancialWindow(scale,transformed.value.x)}};
}
