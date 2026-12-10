import {array,choice,fail,number,record,text,ValidationFailure} from '../internal/data/validation.js';
import {invalid,ok} from '../internal/diagnostics.js';
import type {ChartResult} from '../public/chart-types.js';
import type {PlanColumnPlacement,PlanColumnPlacementSeries} from '../public/column-placement-types.js';

export interface ColumnPlacement {
  readonly grouping:'grouped'|'overlay';
  readonly bySeries:ReadonlyMap<string,PlanColumnPlacementSeries>;
}

export function readColumnPlacement(config:PlanColumnPlacement|undefined, known:readonly string[]):ChartResult<ColumnPlacement|undefined>{
  if(config===undefined)return ok(undefined);
  if(!known.length)return invalid('INVALID_CONFIG','COLUMN_PLACEMENT_REQUIRES_COLUMNS','options.columnPlacement');
  try{
    const path='options.columnPlacement',value=record(config,['grouping','series'],[],path);
    const grouping=Object.hasOwn(value,'grouping')?choice(value.grouping,['grouped','overlay'],path+'.grouping'):'grouped';
    const bySeries=new Map<string,PlanColumnPlacementSeries>();
    if(Object.hasOwn(value,'series'))for(const [index,entry]of array(value.series,16,path+'.series').entries()){
      const p=path+'.series['+index+']',item=record(entry,['id','width','offset'],['id'],p),id=text(item.id,p+'.id',256);
      if(bySeries.has(id)||!known.includes(id))fail(p+'.id','UNKNOWN_OR_REPEATED_COLUMN_PLACEMENT_ID');
      const width=Object.hasOwn(item,'width')?number(item.width,p+'.width',.25,1024):undefined;
      const offset=Object.hasOwn(item,'offset')?number(item.offset,p+'.offset',-.5,.5):undefined;
      bySeries.set(id,{id,...(width===undefined?{}:{width}),...(offset===undefined?{}:{offset})});
    }
    return ok({grouping,bySeries});
  }catch(error){
    if(error instanceof ValidationFailure)return {status:'invalid',diagnostic:error.diagnostic};
    return invalid('INVALID_CONFIG','BAD_COLUMN_PLACEMENT','options.columnPlacement');
  }
}
