import {array,choice,color,fail,number,record,text,ValidationFailure} from '../internal/data/validation.js';
import {createLinearScale} from '../internal/math/linear.js';
import {planAdditional} from './additional.js';
import {planningFailure} from './diagnostics.js';
import {freezePlan} from './input.js';
import {projectPolygonGeometry,validatePolygon} from './parts.js';
import {readPlanTitle} from './plan-presentation.js';
import {projectMixedIntervals,projectMixedNumericLine} from './mixed-numeric-geometry.js';
import type {PlanMixedIntervalColumnPoint,PlanMixedNumericLayout,PlanMixedNumericSeries,PlanMixedNumericSpec,PlanMixedSpec,PlanObservation,PlanOptions,PlanReference,PlanResult,PlanScatterSpec,PlanSeries} from '../public/plan-types.js';

type Region = Extract<PlanMixedNumericSeries, {type:'polygon'}>;

export function hasMixedNumericLayers(spec:PlanMixedSpec):spec is PlanMixedNumericSpec {
  return Array.isArray(spec.series)&&spec.series.some(series=>series?.type==='polygon'||series?.type==='scatter'||series?.type==='interval-column');
}

/** Scatter owns the domains, ticks, view and point identities for the composition. */
export function planMixedNumeric(spec:PlanMixedNumericSpec,options:PlanOptions,references?:readonly PlanReference[]):PlanResult {
  try {
    if(options.stacking!==undefined||options.columnPlacement!==undefined)fail('options','UNSUPPORTED_MIXED_NUMERIC_OPTIONS');
    const input=record(spec,['family','title','description','axes','series'],['family','title','axes','series'],'spec');
    const {title,description}=readPlanTitle(input);
    const axes=record(input.axes,['x','y'],['x','y'],'axes') as PlanMixedNumericSpec['axes'];
    const polygons=new Map<string,Region>(),seriesKinds:PlanMixedNumericLayout['series'][number][]=[];
    const lines=new Map<string,PlanScatterSpec['series'][number]['data']>();
    const intervals=new Map<string,readonly PlanMixedIntervalColumnPoint[]>();
    let count=0;
    const source:PlanScatterSpec['series']=array(input.series,16,'series').map((raw,index)=>{
      const path='series['+index+']',item=record(raw,['type','id','name','color','data'],['type','id','name','data'],path);
      const type=choice(item.type,['polygon','scatter','line','interval-column'],path+'.type');
      const id=text(item.id,path+'.id',64),name=text(item.name,path+'.name');
      const common={id,name,...(item.color===undefined?{}:{color:color(item.color,path+'.color')})};
      const data=array(item.data,10_000,path+'.data');
      count+=data.length;
      if(count>10_000)fail('series.data','RESOURCE_LIMIT');
      seriesKinds.push({id,type});
      if(type==='scatter'||type==='line'){
        const points=data as PlanScatterSpec['series'][number]['data'];
        if(type==='line')lines.set(id,points);
        return {...common,data:points};
      }
      if(type==='interval-column'){
        const points=readIntervals(data,path);
        intervals.set(id,points);
        return {...common,data:intervalExtents(points)};
      }
      const pointIds=new Set<string>(),coordinates=new Set<string>();
      const vertices=data.map((point,i)=>{
        const key=path+'.data['+i+']',entry=record(point,['id','x','y'],['id','x','y'],key);
        const pointId=text(entry.id,key+'.id',64),x=number(entry.x,key+'.x'),y=number(entry.y,key+'.y');
        const coordinate=JSON.stringify([x,y]);
        if(pointIds.has(pointId)||coordinates.has(coordinate))fail(key,'DUPLICATE_POLYGON_VERTEX');
        pointIds.add(pointId);coordinates.add(coordinate);
        return {id:pointId,x,y};
      });
      if(vertices.length)validatePolygon(vertices,path+'.data');
      polygons.set(id,{...common,type,data:vertices});
      return {...common,data:vertices};
    });
    const continuousAxes=intervals.size?
      {...axes,y:{...axes.y,includeZero:axes.y.includeZero??true}}:axes;
    const plan:PlanScatterSpec={family:'scatter',title,description,axes:continuousAxes,series:source};
    const result=planAdditional(plan,options.width,options.height,options.hiddenSeriesIds??[],options.viewport,references,
      (frame,context)=>{
        const {plot,xDomain,yDomain}=context;
        const xRange:readonly[number,number]=axes.x.reversed?[plot.x+plot.width,plot.x]:[plot.x,plot.x+plot.width];
        const yRange:readonly[number,number]=axes.y.reversed?[plot.y,plot.y+plot.height]:[plot.y+plot.height,plot.y];
        const x=createLinearScale(xDomain,xRange,false),y=createLinearScale(yDomain,yRange,false);
        if(x.status==='invalid')throw new ValidationFailure(x.diagnostic);
        if(y.status==='invalid')throw new ValidationFailure(y.diagnostic);
        const regions:PlanSeries[]=[];
        for(const item of frame.legend){
          const region=item.visible?polygons.get(item.id):undefined;
          if(!region)continue;
          const vertices=region.data.map(point=>{
            const px=x.value.map(point.x),py=y.value.map(point.y);
            if(px===null||py===null)fail('series.data','UNREPRESENTABLE_POLYGON_VERTEX');
            return {x:px,y:py};
          });
          regions.push({id:item.id,name:item.name,color:item.color,...projectPolygonGeometry(vertices,plot)});
        }
        const columns:PlanSeries[]=[],overlays:PlanSeries[]=[],intervalObservations:PlanObservation[]=[];
        const layers=new Map(frame.series.map(layer=>[layer.id,layer]));
        for(const item of frame.legend){
          if(!item.visible||polygons.has(item.id))continue;
          const points=lines.get(item.id),pointIntervals=intervals.get(item.id);
          const layer=layers.get(item.id);
          if(pointIntervals){
            const geometry=projectMixedIntervals(pointIntervals,item,context);
            columns.push({id:item.id,name:item.name,color:item.color,bars:geometry.bars});
            intervalObservations.push(...geometry.observations);
          }else if(points)overlays.push({id:item.id,name:item.name,color:item.color,...layer,
            commands:projectMixedNumericLine(points,context)});
          else if(layer)overlays.push(layer);
        }
        const observations=frame.observations.filter(observation=>
          !polygons.has(observation.id.seriesId)&&!intervals.has(observation.id.seriesId));
        return {...frame,series:[...regions,...columns,...overlays],observations:[...intervalObservations,...observations]};
      },options.referenceBands,options.includeContinuousPlot);
    if(result.status==='invalid')return result;
    const frame={...result.frame,family:'mixed' as const,mixedNumeric:{series:seriesKinds}};
    const hasGeometry=frame.series.some(series=>series.commands?.length||series.areaCommands?.length);
    return freezePlan({status:hasGeometry||frame.observations.length?'ok':'empty',frame});
  } catch(error) {
    return planningFailure(error);
  }
}

function readIntervals(data:readonly unknown[],path:string):PlanMixedIntervalColumnPoint[]{
  const ids=new Set<string>();
  return data.map((raw,index)=>{
    const key=path+'.data['+index+']';
    const point=record(raw,['id','start','end','y'],['id','start','end','y'],key);
    const id=text(point.id,key+'.id',64), start=number(point.start,key+'.start'), end=number(point.end,key+'.end');
    const y=point.y===null?null:number(point.y,key+'.y');
    if(ids.has(id))fail(key+'.id','DUPLICATE_INTERVAL_ID');
    if(end<=start||!Number.isFinite(end-start))fail(key,'BAD_COLUMN_INTERVAL');
    ids.add(id);
    return {id,start,end,y};
  });
}

function intervalExtents(points:readonly PlanMixedIntervalColumnPoint[]):PlanScatterSpec['series'][number]['data']{
  let start=Infinity,end=-Infinity,minimum=Infinity,maximum=-Infinity;
  for(const point of points){
    if(point.y===null)continue;
    start=Math.min(start,point.start);end=Math.max(end,point.end);
    minimum=Math.min(minimum,point.y);maximum=Math.max(maximum,point.y);
  }
  return start===Infinity?[]:[{id:'domain-start',x:start,y:minimum},{id:'domain-end',x:end,y:maximum}];
}
