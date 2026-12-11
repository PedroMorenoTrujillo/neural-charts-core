import { invalidPlan } from './diagnostics.js';
import {validateMixed} from '../mixed/validate.js';
import {normalizeMixed} from '../mixed/data.js';
import {mixedStackDomain} from './mixed-stack.js';
import {projectStacked} from '../stacked/geometry.js';
import {planStackLabels} from './stack-labels.js';
import {createMixedCategoryFrame} from '../mixed/frame.js';
import {projectMixed} from '../mixed/geometry.js';
import {readColumnPlacement} from '../column/placement.js';
import {mixedScene} from '../mixed/scene.js';
import {mixedErrorbarExtent,mixedErrorbarLegend,prepareMixedErrorbars,projectMixedErrorbars} from './mixed-errorbars.js';
import {finiteExtent,normalizeNumericDomain} from '../internal/math/domain.js';
import {seriesKey} from '../line/normalize.js';
import {selectNumericTicks} from '../internal/math/numeric-ticks.js';
import {createLinearScale} from '../internal/math/linear.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import {emptyLayers} from '../internal/axes/scene.js';
import type {AxesPlan} from '../internal/axes/plan.js';
import {withViewportDomains} from '../internal/interaction/viewport-axes.js';
import {viewportCategoryWindow} from '../internal/interaction/viewport.js';
import {preparePlanViewport,planViewportState,planLineViewportScales} from './viewport.js';
import {withPlanReferences,referenceCategories} from './references.js';
import {freezePlan} from './input.js';
import type {PlanMixedSpec,PlanOptions,PlanReference,PlanResult,PlanSeries,PlanObservation} from '../public/plan-types.js';

/** One category frame and one value scale; no overlaid independent charts. */
export function planMixed(spec:PlanMixedSpec,options:PlanOptions,references?:readonly PlanReference[]):PlanResult{
  const preparedErrors=Array.isArray(spec.series)&&spec.series.some(series=>series?.type==='errorbar')?prepareMixedErrorbars(spec):undefined;
  if(preparedErrors?.status==='invalid')return preparedErrors;
  const errors=preparedErrors?.value;
  const checked=validateMixed({...(errors?.scalar??spec),...(references?{references}:{})});if(checked.status==='invalid')return checked;
  const input=checked.value,hidden=options.hiddenSeriesIds??[],hiddenIds=new Set(hidden);
  const validIds=new Set(errors?.layout.series.map(series=>series.id)??input.series.map(series=>series.id));
  if(hidden.some(id=>!validIds.has(id)))return invalidPlan('UNKNOWN_SERIES','options.hiddenSeriesIds');
  const state={hiddenSeriesIds:errors?input.series.filter(series=>hiddenIds.has(series.id)).map(series=>series.id):[...hidden]};
  if(input.axes.x.values.length>64)return invalidPlan('LABEL_LIMIT','axes.x.values');
  const data=normalizeMixed(input),domains=mixedStackDomain(data,state,options.stacking);if(domains.status==='invalid')return domains;
  const placement=readColumnPlacement(options.columnPlacement,options.columnPlacement===undefined?[]:data.column.series.map(s=>s.spec.id));if(placement.status==='invalid')return placement;
  if(options.stacking&&!data.column.series.length)return invalidPlan('STACKING_REQUIRES_COLUMNS','options.stacking');
  const {width,height}=options,plot={x:16,y:14,width:width-32,height:height-28},palette=defaultPalette('light',false);
  const ranks=errors?new Map(errors.layout.series.map((series,index)=>[series.id,index])):undefined;
  const scalarLegend=input.series.map((s,i)=>({id:s.id,name:s.name,color:s.color??palette.series[(ranks?.get(s.id)??i)%palette.series.length]!,visible:!hiddenIds.has(s.id)}));
  const legend=errors?mixedErrorbarLegend(errors,scalarLegend,palette.series,hiddenIds):scalarLegend;
  const base={schema:'nc-plan/1' as const,family:'mixed' as const,width,height,title:input.title,description:input.description??'',unit:input.axes.y.title??'',legend,
    ...(errors?{mixedErrorbars:errors.layout}:{})};
  let domain=errors&&input.axes.y.domain?input.axes.y.domain:domains.value.y;
  const errorExtent=input.axes.y.domain?null:mixedErrorbarExtent(errors,hiddenIds);
  if(errorExtent){
    const expanded=normalizeNumericDomain(finiteExtent([...(domain??[]),...errorExtent]),{
      includeZero:input.axes.y.includeZero===true||input.series.some(series=>series.type!=='line'),
    });
    if(expanded.status==='invalid')return expanded;
    if(expanded.status==='ok')domain=expanded.domain;
  }
  if(!domain)return freezePlan({status:'empty',frame:withPlanReferences({...base,series:[],observations:[],labels:[],grid:[]},references,undefined,options.referenceBands)});
  let yt=selectNumericTicks(domain,{nice:input.axes.y.nice??!input.axes.y.domain,targetCount:input.axes.y.ticks?.targetCount??5});if(yt.status==='invalid')return yt;
  const prepared=preparePlanViewport(input.axes,{x:null,y:yt.value.domain},options.viewport);if(prepared.status==='invalid')return prepared;
  const view=prepared.value,scoped=withViewportDomains({x:null,y:yt.value.domain},view);
  if(view?.value.y){yt=selectNumericTicks(scoped.y!,{nice:false,targetCount:input.axes.y.ticks?.targetCount??5});if(yt.status==='invalid')return yt;}
  const window=view?.value.x?viewportCategoryWindow(view.value.x)??undefined:undefined,all=input.axes.x.values;
  const first=window?all.findIndex(c=>c.id===window.firstId):0,last=window?all.findIndex(c=>c.id===window.lastId):all.length-1;
  const visible=all.slice(first,last+1),shared=createMixedCategoryFrame(visible.map(c=>c.id),plot,input.groupGap);if(shared.status==='invalid')return shared;
  const y=createLinearScale(yt.value.domain,input.axes.y.reversed?[plot.y,plot.y+plot.height]:[plot.y+plot.height,plot.y],false);if(y.status==='invalid')return y;
  const extended=planLineViewportScales(input.axes,plot,null,yt.value.domain,view);if(extended.status==='invalid')return extended;
  const maps=extended.value??{mapX:(value:string|number)=>typeof value==='string'?shared.value.points.center(value):null,mapY:y.value.map};
  const axes:AxesPlan={plot,tooSmall:false,...maps,x:{domain:null,ticks:visible.map(c=>c.id),labels:[],interval:null,target:6},y:{domain:yt.value.domain,ticks:yt.value.ticks,labels:[],interval:null,target:5},xTitle:null,yTitle:null,font:{family:'sans-serif',size:12,weight:400},direction:'ltr'};
  const stacked=options.stacking?projectStacked(data.column,state,plot,yt.value.domain,options.stacking,window):undefined;if(stacked?.status==='invalid')return stacked;
  if(stacked?.status==='ok'&&options.stacking==='percent')for(const row of stacked.value.stack.categories.values())if(!row.complete&&shared.value.points.center(row.id)!==null)return invalidPlan('INCOMPLETE_PERCENT_CATEGORY','series');
  const projected=projectMixed(data,state,axes,shared.value,window,stacked?.status==='ok'?stacked.value:undefined,options.stacking==='percent',placement.value);if(projected.status==='invalid')return projected;
  const p=projected.value,layers=emptyLayers(),painted=mixedScene(p,palette,layers,new Map());if(painted.status==='invalid')return painted;
  const series:PlanSeries[]=[],observations:PlanObservation[]=[];
  for(const s of p.line.series){
    const id=s.series.spec.id,color=legend.find(item=>item.id===id)!.color,key=seriesKey(id),type=data.kinds.get(id);
    if(type==='column')series.push({id,name:s.series.spec.name,color,bars:(p.column?.rects??[]).filter(rect=>rect.series.spec.id===id).map(rect=>({pointId:rect.point.id,x:rect.x,y:rect.y,width:rect.width,height:rect.height}))});
    else series.push({id,name:s.series.spec.name,color,commands:s.commands,...(type==='area'?{areaCommands:layers.marks.flatMap(mark=>mark.type==='path'&&mark.key.startsWith(key+'|area:')?mark.commands:[])}:{})});
  }
  const percentages=new Map<string,number>();if(stacked?.status==='ok')for(const s of stacked.value.stack.series)for(const segment of s.segments)if(segment.percentage!==null)percentages.set(JSON.stringify([s.id,segment.point.id]),segment.percentage);
  for(const row of p.index.targets)for(const target of row){const s=target.series.series.spec,point=target.point,label=data.line.labels.get(String(point.point.x))??String(point.point.x),coordinate=maps.mapX(point.point.x)!,percentage=percentages.get(JSON.stringify([s.id,point.point.id]));observations.push({id:{seriesId:s.id,pointId:point.point.id},label,seriesName:s.name,value:point.point.y!,x:point.x,y:point.y,color:legend.find(item=>item.id===s.id)!.color,...(percentage===undefined?{}:{percentage}),group:{key:JSON.stringify(['category',point.point.x]),label,coordinate}});}
  const annotations=stacked?.status==='ok'&&options.stacking?planStackLabels(stacked.value.stack.categories.values(),options.stacking,yt.value.domain,maps.mapX,maps.mapY):undefined;
  // Preserve semantic/legend order while matching the owner's paint precedence.
  const rank=(id:string)=>data.kinds.get(id)==='area'?0:data.kinds.get(id)==='column'?1:2;
  series.sort((a,b)=>rank(a.id)-rank(b.id));
  if(errors){
    const columns=new Map<string,Map<string,{center:number;width:number}>>();
    for(const rect of p.column?.rects??[]){
      const id=rect.series.spec.id;
      let slots=columns.get(id);
      if(!slots)columns.set(id,slots=new Map());
      slots.set(rect.point.x,{center:rect.x+rect.width/2,width:rect.width});
    }
    const overlay=projectMixedErrorbars(errors,legend,{plot,domain:yt.value.domain,mapX:maps.mapX,mapY:maps.mapY,
      bands:shared.value.bands,labels:data.line.labels,columns});
    series.push(...overlay.series);observations.push(...overlay.observations);
    observations.sort((a,b)=>ranks!.get(a.id.seriesId)!-ranks!.get(b.id.seriesId)!);
  }
  const frame=withPlanReferences({...base,series,observations,...(annotations?{annotations}:{}),labels:visible.map(c=>({x:maps.mapX(c.id)!,label:c.label??c.id})),grid:yt.value.ticks.map(value=>({y:maps.mapY(value)!,label:String(value),value:value,type:'number' as const})),...(view?{viewport:planViewportState(view,{x:null,y:yt.value.domain},input.axes,plot)!}:{})},references,{plot,domains:{x:null,y:yt.value.domain},...maps,bandSourceAxes:input.axes,categories:referenceCategories(all,plot,maps.mapX)},options.referenceBands);
  return freezePlan({status:observations.length?'ok':'empty',frame});
}
