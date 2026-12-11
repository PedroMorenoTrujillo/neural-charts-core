import { invalidPlan } from './diagnostics.js';
import {validateMixed} from '../mixed/validate.js';
import {normalizeMixed} from '../mixed/data.js';
import {mixedStackDomain} from './mixed-stack.js';
import {projectStacked} from '../stacked/geometry.js';
import {planStackLabels} from './stack-labels.js';
import {createMixedCategoryFrame} from '../mixed/frame.js';
import {projectMixed} from '../mixed/geometry.js';
import {mixedScene} from '../mixed/scene.js';
import {projectColumn} from '../column/geometry.js';
import {readColumnPlacement} from '../column/placement.js';
import {seriesKey} from '../line/normalize.js';
import {selectNumericTicks} from '../internal/math/numeric-ticks.js';
import {createLinearScale} from '../internal/math/linear.js';
import {finiteExtent,normalizeNumericDomain} from '../internal/math/domain.js';
import {mixedErrorbarExtent,mixedErrorbarLegend,prepareMixedErrorbars,projectMixedErrorbars} from './mixed-errorbars.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import {emptyLayers} from '../internal/axes/scene.js';
import type {AxesPlan} from '../internal/axes/plan.js';
import {withViewportDomains} from '../internal/interaction/viewport-axes.js';
import {viewportCategoryWindow} from '../internal/interaction/viewport.js';
import {preparePlanViewport,planViewportState,planLineViewportScales} from './viewport.js';
import {withPlanReferences,referenceCategories,type PlanReferenceValueAxis} from './references.js';
import {freezePlan} from './input.js';
import {planMixed} from './mixed.js';
import type {MixedChartSpec} from '../public/mixed-types.js';
import type {PlanMixedErrorbarSpec,PlanMixedRangeSpec} from '../public/mixed-range-plan-types.js';
import type {PlanCartesianMixedSpec,PlanOptions,PlanReference,PlanResult,PlanSeries,PlanObservation,PlanMixedAxesLayout,PlanFrame,PlanMixedYAxisFrame,PlanAdditionalYAxis} from '../public/plan-types.js';

type ValueAxis = Readonly<{id: string; axis: MixedChartSpec['axes']['y']}>;
type DomainWindow = readonly [number, number];

/** Independent value scales inside one coordinated category/column-placement owner. */
export function planMixedAxes(spec:PlanCartesianMixedSpec|PlanMixedErrorbarSpec|PlanMixedRangeSpec,options:PlanOptions,references?:readonly PlanReference[]):PlanResult{
  if(!spec.axes||!Array.isArray(spec.series)||spec.series.some(s=>!s||s.yAxis!==undefined&&typeof s.yAxis!=='string'))return invalidPlan('BAD_MIXED_AXIS_ASSIGNMENT','series.yAxis');
  const {secondaryY,additionalY,...axes}=spec.axes,series=spec.series.map(({yAxis,...s})=>s),clean={...spec,axes,series};
  const declarations:ValueAxis[]=[{id:'primary',axis:axes.y}];
  if(secondaryY!==undefined)declarations.push({id:'secondary',axis:secondaryY});
  const axisIds=new Set(['primary','secondary']);
  const additional:PlanAdditionalYAxis[]=[];
  if(additionalY!==undefined){
    if(!Array.isArray(additionalY)||!additionalY.length||additionalY.length>16-declarations.length)return invalidPlan('BAD_ADDITIONAL_Y_AXES','axes.additionalY');
    for(const [index,value] of additionalY.entries()){
      const path='axes.additionalY['+index+']';
      if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>key!=='id'&&key!=='axis'&&key!=='side')||!value.axis)return invalidPlan('BAD_ADDITIONAL_Y_AXIS',path);
      if(typeof value.id!=='string'||value.id.length>64||!value.id.trim()||axisIds.has(value.id))return invalidPlan('BAD_ADDITIONAL_Y_AXIS_ID',path+'.id');
      if(value.side!==undefined&&value.side!=='left'&&value.side!=='right')return invalidPlan('BAD_ADDITIONAL_Y_AXIS_SIDE',path+'.side');
      axisIds.add(value.id);
      declarations.push(value);
      additional.push(value);
    }
  }
  const preparedErrors=series.some(s=>s.type==='errorbar')?prepareMixedErrorbars(clean):undefined;
  if(preparedErrors?.status==='invalid')return preparedErrors;
  const errors=preparedErrors?.value;
  const scalarSeries=series.filter(s=>s.type!=='errorbar');
  const scalarAssignments=new Map(spec.series.filter(s=>s.type!=='errorbar').map(s=>[s.id,s.yAxis??'primary']));
  const groups=new Map(declarations.map(({id})=>[id,[] as typeof scalarSeries]));
  const assignment=new Map<string,string>();
  for(const [index,source] of spec.series.entries()){
    const linked=source.type==='errorbar'&&source.linkedTo!==undefined?scalarAssignments.get(source.linkedTo):undefined;
    if(linked!==undefined&&source.yAxis!==undefined&&source.yAxis!==linked)
      return invalidPlan('ERRORBAR_LINK_AXIS_MISMATCH','series['+index+'].yAxis');
    const id=source.yAxis??linked??'primary',group=groups.get(id);
    if(!group){
      if(id==='secondary')return invalidPlan('MISSING_SECONDARY_AXIS','axes.secondaryY');
      if(!additional.length)return invalidPlan('BAD_MIXED_AXIS_ASSIGNMENT','series.yAxis');
      return invalidPlan('UNKNOWN_MIXED_Y_AXIS','series['+index+'].yAxis');
    }
    assignment.set(source.id,id);
    const item=series[index]!;
    if(item.type!=='errorbar')group.push(item);
  }
  if(declarations.length===1)return planMixed(clean,options,references);
  const errorGroups=declarations.map(({id})=>errors?{...errors,errors:errors.errors.filter(error=>assignment.get(error.id)===id)}:undefined);
  // Validate all source identities and type-specific options before partitioning.
  // Explicit Y domains are checked on their own assigned series, never against
  // unrelated columns on another value scale.
  const {domain,includeZero,...restY}=axes.y,schemaY={...restY,...(!additional.length&&includeZero!==undefined?{includeZero}:{})};
  const {capWidth:_capWidth,...scalarSpec}={...clean,capWidth:'capWidth' in clean?clean.capWidth:undefined};
  const scalar={...scalarSpec,series:scalarSeries};
  const schema=validateMixed({...scalar,axes:{...axes,y:schemaY}});if(schema.status==='invalid')return schema;
  const placement=readColumnPlacement(options.columnPlacement,options.columnPlacement===undefined?[]:schema.value.series.filter(s=>s.type==='column').map(s=>s.id));if(placement.status==='invalid')return placement;
  if(options.stacking&&!schema.value.series.some(s=>s.type==='column'))return invalidPlan('STACKING_REQUIRES_COLUMNS','options.stacking');
  if(schema.value.axes.x.values.length>64)return invalidPlan('LABEL_LIMIT','axes.x.values');
  const ids=new Set(assignment.keys()),hidden=options.hiddenSeriesIds??[],hiddenIds=new Set(hidden);
  if(hidden.some(id=>!ids.has(id)))return invalidPlan('UNKNOWN_SERIES','options.hiddenSeriesIds');
  const inputs:MixedChartSpec[]=[];
  for(const [index,{id,axis}] of declarations.entries()){
    const group=groups.get(id)!;
    if(!group.length&&!errorGroups[index]?.errors.length)return invalidPlan(additional.length?'MIXED_AXIS_REQUIRES_SERIES':'MIXED_AXES_REQUIRE_BOTH_GROUPS','series.yAxis');
    const input=validateMixed({...scalar,axes:{...axes,y:axis},series:group});
    if(input.status==='invalid'){
      const path=input.diagnostic.path;
      if(id==='primary'||id==='secondary'||!path.startsWith('axes.y'))return input;
      const additionalIndex=index-(secondaryY===undefined?1:2);
      return {...input,diagnostic:{...input.diagnostic,path:'axes.additionalY['+additionalIndex+'].axis'+path.slice('axes.y'.length)}};
    }
    inputs.push(input.value);
  }
  const primary=inputs[0]!,data=inputs.map(normalizeMixed),state={hiddenSeriesIds:[...hidden]},full:(DomainWindow|null)[]=[];
  for(const [index,d]of data.entries()){
    let domains=mixedStackDomain(d,state,options.stacking);if(domains.status==='invalid')return domains;
    if(!domains.value.y&&inputs[index]!.series.every(s=>hidden.includes(s.id))){domains=mixedStackDomain(d,{hiddenSeriesIds:[]},options.stacking);if(domains.status==='invalid')return domains;}
    const y=inputs[index]!.axes.y,errorGroup=errorGroups[index];
    let domain=domains.value.y??(errorGroup?.errors.length?y.domain??null:null);
    const errorExtent=y.domain?null:mixedErrorbarExtent(errorGroup,hiddenIds);
    if(errorExtent){
      const expanded=normalizeNumericDomain(finiteExtent([...(domain??[]),...errorExtent]),{
        includeZero:y.includeZero===true||inputs[index]!.series.some(series=>series.type!=='line'),
      });
      if(expanded.status==='invalid')return expanded;
      if(expanded.status==='ok')domain=expanded.domain;
    }
    if(!domain&&errorGroup?.errors.length){
      const extent=mixedErrorbarExtent(errorGroup,new Set());
      if(extent){
        const expanded=normalizeNumericDomain(finiteExtent(extent),{includeZero:y.includeZero===true});
        if(expanded.status==='invalid')return expanded;
        if(expanded.status==='ok')domain=expanded.domain;
      }
    }
    if(!domain){full.push(null);continue;}
    const t=selectNumericTicks(domain,{nice:y.nice??!y.domain,targetCount:y.ticks?.targetCount??5});if(t.status==='invalid')return t;full.push(t.value.domain);
  }
  const {width,height}=options,plot={x:16,y:14,width:width-32,height:height-28},palette=defaultPalette('light',false);
  const order=new Map(spec.series.map((s,i)=>[s.id,i]));
  const scalarLegend=schema.value.series.map((s,i)=>({id:s.id,name:s.name,color:s.color??palette.series[(order.get(s.id)??i)%palette.series.length]!,visible:!hiddenIds.has(s.id)}));
  const legend=errors?mixedErrorbarLegend(errors,scalarLegend,palette.series,hiddenIds):scalarLegend,byId=new Map(legend.map(l=>[l.id,l]));
  const base={schema:'nc-plan/1' as const,family:'mixed' as const,width,height,title:schema.value.title,description:schema.value.description??'',unit:primary.axes.y.title??'',legend,
    ...(errors?{mixedErrorbars:errors.layout}:{})};
  if(!full[0]&&options.viewport?.axes!=='x'&&options.viewport!==undefined)return invalidPlan('PRIMARY_DOMAIN_REQUIRED_FOR_Y_VIEWPORT','axes.y');
  const prepared=preparePlanViewport(primary.axes,{x:null,y:full[0]!},options.viewport);if(prepared.status==='invalid')return prepared;
  const view=prepared.value,scoped=withViewportDomains({x:null,y:full[0]!},view),displayed=[...full];displayed[0]=scoped.y;
  if(view?.value.y&&scoped.y&&full[0]){
    const primaryScale=createLinearScale(full[0],primary.axes.y.reversed?[0,1]:[1,0],false);
    if(primaryScale.status==='invalid')return primaryScale;
    const first=primaryScale.value.map(scoped.y[0]),last=primaryScale.value.map(scoped.y[1]);
    for(const [index,{id}] of declarations.entries()){
      const domain=full[index];if(index===0||!domain)continue;
      const scale=createLinearScale(domain,inputs[index]!.axes.y.reversed?[0,1]:[1,0],false);
      if(scale.status==='invalid')return scale;
      const start=first===null?null:scale.value.invert(first),end=last===null?null:scale.value.invert(last);
      if(start===null||end===null||start===end)return invalidPlan(id==='secondary'?'UNREPRESENTABLE_SECONDARY_VIEWPORT':'UNREPRESENTABLE_ADDITIONAL_Y_VIEWPORT','viewport.y');
      displayed[index]=[Math.min(start,end),Math.max(start,end)];
    }
  }
  const axisFrame=(index:number):PlanMixedYAxisFrame=>({domain:full[index]!,displayed:displayed[index]!,reversed:inputs[index]!.axes.y.reversed??false});
  const mixedAxes:PlanMixedAxesLayout|undefined=secondaryY===undefined?undefined:{mode:'dual-y',primary:axisFrame(0),secondary:axisFrame(1),series:spec.series.flatMap(s=>{const yAxis=assignment.get(s.id);return yAxis==='primary'||yAxis==='secondary'?[{id:s.id,yAxis}]:[];})};
  type GridTick=Readonly<{y:number;label:string;value:number;type:'number'}>;
  const grids:GridTick[][]=declarations.map(()=>[]);
  const describeAxes=()=>({
    ...(mixedAxes?{mixedAxes}:{}),
    ...(additional.length?{additionalYAxes:additional.map((axis,offset)=>{
      const index=offset+(secondaryY===undefined?1:2);
      return {...axisFrame(index),id:axis.id,side:axis.side??'right',title:inputs[index]!.axes.y.title??'',seriesIds:spec.series.filter(series=>assignment.get(series.id)===axis.id).map(series=>series.id),grid:grids[index]!};
    })}:{}),
  });
  if(full.every(d=>d===null))return freezePlan({status:'empty',frame:withPlanReferences({...base,...describeAxes(),series:[],observations:[],labels:[],grid:[]},references,undefined,options.referenceBands)});
  const window=view?.value.x?viewportCategoryWindow(view.value.x)??undefined:undefined,all=primary.axes.x.values;
  const first=window?all.findIndex(c=>c.id===window.firstId):0,last=window?all.findIndex(c=>c.id===window.lastId):all.length-1,visible=all.slice(first,last+1);
  const shared=createMixedCategoryFrame(visible.map(c=>c.id),plot,spec.groupGap);if(shared.status==='invalid')return shared;
  // The original column owner allocates every visible series slot once, across
  // all value axes. Its temporary Y is irrelevant; only X/width are consumed.
  const globalData=normalizeMixed(schema.value),slotDomain=placement.value?[-Number.MAX_VALUE,Number.MAX_VALUE] as const:[0,1] as const;
  const slots=options.stacking?undefined:projectColumn(globalData.column,state,plot,slotDomain,window,{bands:shared.value.bands,mapValue:()=>plot.y+plot.height},placement.value);if(slots?.status==='invalid')return slots;
  const stackAxes=data.flatMap((d,i)=>d.column.series.some(s=>!hidden.includes(s.spec.id))?[i]:[]),annotations:NonNullable<PlanFrame['annotations']>[number][]=[];
  const paint:PlanSeries[]=[],observations:PlanObservation[]=[];
  const additionalMaps=new Map<string, PlanReferenceValueAxis>();
  let primaryMap:((v:number)=>number|null)|undefined,secondaryMap:((v:number)=>number|null)|undefined,categoryMap:(v:string|number)=>number|null=v=>typeof v==='string'?shared.value.points.center(v):null;
  for(const [index,d]of data.entries()){
    const domain=displayed[index];if(!domain)continue;const input=inputs[index]!,ticks=selectNumericTicks(domain,{nice:false,targetCount:input.axes.y.ticks?.targetCount??5});if(ticks.status==='invalid')return ticks;
    const y=createLinearScale(domain,input.axes.y.reversed?[plot.y,plot.y+plot.height]:[plot.y+plot.height,plot.y],false);if(y.status==='invalid')return y;
    const extended=planLineViewportScales(input.axes,plot,null,domain,view);if(extended.status==='invalid')return extended;
    const maps=extended.value??{mapX:categoryMap,mapY:y.value.map},axisId=declarations[index]!.id;
    categoryMap=maps.mapX;
    if(axisId==='primary')primaryMap=maps.mapY;
    else if(axisId==='secondary')secondaryMap=maps.mapY;
    else additionalMaps.set(axisId,{domain,map:maps.mapY});
    const axisPlan:AxesPlan={plot,tooSmall:false,...maps,x:{domain:null,ticks:visible.map(c=>c.id),labels:[],interval:null,target:6},y:{domain,ticks:ticks.value.ticks,labels:[],interval:null,target:5},xTitle:null,yTitle:null,font:{family:'sans-serif',size:12,weight:400},direction:'ltr'};
    const stacked=options.stacking&&d.column.series.length?projectStacked(d.column,state,plot,domain,options.stacking,window):undefined;if(stacked?.status==='invalid')return stacked;
    if(stacked?.status==='ok'&&options.stacking==='percent')for(const row of stacked.value.stack.categories.values())if(!row.complete&&shared.value.points.center(row.id)!==null)return invalidPlan('INCOMPLETE_PERCENT_CATEGORY','series');
    const stackSlot=(category:string)=>{const band=shared.value.bands.band(category);if(!band)return null;const count=Math.max(1,stackAxes.length),slot=band.width/count,width=Math.min(slot*(count>1?1-(input.barGap??.12):1),input.maxBarWidth??Infinity);return {x:band.start+Math.max(0,stackAxes.indexOf(index))*slot+(slot-width)/2,width};};
    if(stacked?.status==='ok'&&options.stacking)annotations.push(...planStackLabels(stacked.value.stack.categories.values(),options.stacking,domain,id=>{const slot=stackSlot(id);return slot?slot.x+slot.width/2:null},maps.mapY));
    const projected=projectMixed(d,state,axisPlan,shared.value,window,stacked?.status==='ok'?stacked.value:undefined,options.stacking==='percent');if(projected.status==='invalid')return projected;
    const p=projected.value,layers=emptyLayers(),scene=mixedScene(p,palette,layers,new Map());if(scene.status==='invalid')return scene;
    const percentages=new Map<string,number>();if(stacked?.status==='ok')for(const s of stacked.value.stack.series)for(const segment of s.segments)if(segment.percentage!==null)percentages.set(JSON.stringify([s.id,segment.point.id]),segment.percentage);
    const bars=new Map<string,Readonly<{pointId:string;x:number;y:number;width:number;height:number}>>();
    for(const s of p.line.series){const id=s.series.spec.id,color=byId.get(id)!.color,key=seriesKey(id),type=d.kinds.get(id);
      if(type==='column'){const rects=(p.column?.rects??[]).filter(r=>r.series.spec.id===id).map(r=>{const slot=options.stacking?stackSlot(r.point.x):slots?.status==='ok'?slots.value.byId.get(r.key):undefined;if(!slot)throw Error('Missing coordinated column slot');const bar={pointId:r.point.id,x:slot.x,y:r.y,width:slot.width,height:r.height};bars.set(JSON.stringify([id,r.point.id]),bar);return bar;});paint.push({id,name:s.series.spec.name,color,bars:rects});}
      else paint.push({id,name:s.series.spec.name,color,commands:s.commands,...(type==='area'?{areaCommands:layers.marks.flatMap(mark=>mark.type==='path'&&mark.key.startsWith(key+'|area:')?mark.commands:[])}:{})});
    }
    const valueAxis:Pick<PlanObservation,'valueAxis'|'valueAxisId'>=axisId==='primary'||axisId==='secondary'?{valueAxis:axisId}:{valueAxisId:axisId};
    for(const row of p.index.targets)for(const target of row){const s=target.series.series.spec,point=target.point,percentage=percentages.get(JSON.stringify([s.id,point.point.id])),zeroSlot=options.stacking&&d.kinds.get(s.id)==='column'?stackSlot(String(point.point.x)):null,label=d.line.labels.get(String(point.point.x))??String(point.point.x),bar=bars.get(JSON.stringify([s.id,point.point.id]));observations.push({id:{seriesId:s.id,pointId:point.point.id},label,seriesName:s.name,value:point.point.y!,...(percentage===undefined?{}:{percentage}),...valueAxis,x:bar?bar.x+bar.width/2:zeroSlot?zeroSlot.x+zeroSlot.width/2:point.x,y:point.y,color:byId.get(s.id)!.color,group:{key:JSON.stringify(['category',point.point.x]),label,coordinate:maps.mapX(point.point.x)!}});}
    const errorGroup=errorGroups[index];
    if(errorGroup?.errors.length){
      const columns=new Map<string,Map<string,{center:number;width:number}>>();
      for(const rect of p.column?.rects??[]){
        const id=rect.series.spec.id,bar=bars.get(JSON.stringify([id,rect.point.id]));
        if(!bar)continue;
        let group=columns.get(id);
        if(!group)columns.set(id,group=new Map());
        group.set(rect.point.x,{center:bar.x+bar.width/2,width:bar.width});
      }
      const overlay=projectMixedErrorbars(errorGroup,legend,{plot,domain,mapX:maps.mapX,mapY:maps.mapY,
        bands:shared.value.bands,labels:d.line.labels,columns});
      paint.push(...overlay.series);
      observations.push(...overlay.observations.map(observation=>({...observation,...valueAxis})));
    }
    grids[index]=ticks.value.ticks.map(v=>({y:maps.mapY(v)!,label:String(v),value:v,type:'number' as const}));
  }
  const rank=(id:string)=>globalData.kinds.get(id)==='area'?0:globalData.kinds.get(id)==='column'?1:globalData.kinds.has(id)?2:3;
  paint.sort((a,b)=>rank(a.id)-rank(b.id)||order.get(a.id)!-order.get(b.id)!);
  observations.sort((a,b)=>order.get(a.id.seriesId)!-order.get(b.id.seriesId)!);
  const frame={...base,...describeAxes(),...(options.stacking?{annotations}:{}),series:paint,observations,labels:visible.map(c=>({x:categoryMap(c.id)!,label:c.label??c.id})),grid:grids[0]!,...(secondaryY!==undefined&&full[1]?{secondaryGrid:grids[1]!}:{}),...(view?{viewport:planViewportState(view,{x:null,y:displayed[0]!},primary.axes,plot)!}:{})};
  return freezePlan({status:observations.length?'ok':'empty',frame:withPlanReferences(frame,references,{plot,domains:{x:null,y:displayed[0]!},mapX:categoryMap,...(primaryMap?{mapY:primaryMap}:{}),...(secondaryMap?{secondaryY:{domain:displayed[1]!,map:secondaryMap}}:{}),...(additionalMaps.size?{additionalY:additionalMaps}:{}),bandSourceAxes:primary.axes,categories:referenceCategories(all,plot,categoryMap)},options.referenceBands)});
}
