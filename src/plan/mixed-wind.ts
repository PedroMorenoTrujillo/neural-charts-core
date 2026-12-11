import {invalidPlan} from './diagnostics.js';
import {windGlyph} from './directional.js';
import {freezePlan} from './input.js';
import {planMixedAxes} from './mixed-axes.js';
import {planMixed} from './mixed.js';
import type {PlanMixedErrorbarSpec,PlanMixedWindPoint,PlanMixedWindSpec} from '../public/mixed-range-plan-types.js';
import type {PlanCommand,PlanMixedSpec,PlanOptions,PlanReference,PlanResult} from '../public/plan-types.js';

export function hasMixedWindLayers(spec:PlanMixedSpec):spec is PlanMixedWindSpec{
  return Array.isArray(spec.series)&&spec.series.some(series=>series?.type==='windbarb');
}

export function planMixedWindLayers(spec:PlanMixedWindSpec,options:PlanOptions,references?:readonly PlanReference[]):PlanResult{
  const inputs=new Map<string,Map<string,PlanMixedWindPoint>>();
  const series:PlanMixedErrorbarSpec['series'][number][]=[];
  for(const [index,item] of spec.series.entries()){
    if(item?.type!=='windbarb'){series.push(item);continue;}
    const path='series['+index+']';
    if(!Array.isArray(item.data)||item.data.length>2048||Object.keys(item).some(key=>!['type','id','name','color','yAxis','data'].includes(key)))
      return invalidPlan('BAD_MIXED_WIND_SERIES',path);
    const values=new Map<string,PlanMixedWindPoint>();
    for(const [i,point] of item.data.entries()){
      if(!point||Object.keys(point).some(key=>!['id','x','value','direction'].includes(key))||
        point.value!==null&&(!Number.isFinite(point.value)||point.value<0||point.value>150)||
        point.direction!==null&&(!Number.isFinite(point.direction)||point.direction<0||point.direction>=360))
        return invalidPlan('BAD_MIXED_WIND_POINT',path+'.data['+i+']');
      values.set(point.id,point);
    }
    inputs.set(item.id,values);
    const {type:_type,data,...presentation}=item;
    series.push({...presentation,type:'line',data:data.map(({id,x,value})=>({id,x,y:value}))});
  }
  const projection={...spec,series};
  const result=spec.axes.secondaryY!==undefined||spec.axes.additionalY!==undefined||series.some(item=>item?.yAxis!==undefined)
    ?planMixedAxes(projection,options,references):planMixed(projection,options,references);
  if(result.status==='invalid'||result.status==='empty')return result;
  const length=Math.min(24,result.frame.width/5,result.frame.height/5);
  const geometry=new Map<string,{path:PlanCommand[];fill:PlanCommand[]}>();
  const observations=result.frame.observations.map(observation=>{
    const point=inputs.get(observation.id.seriesId)?.get(observation.id.pointId);
    if(!point)return observation;
    const {x,y,value}=observation,direction=point.direction,id=observation.id.seriesId;
    let glyph=geometry.get(id);
    if(!glyph)geometry.set(id,glyph={path:[],fill:[]});
    windGlyph(glyph.path,glyph.fill,x,y,value,direction,length);
    return {...observation,wind:{direction},hit:{type:'circle' as const,cx:x,cy:y,radius:12}};
  });
  const marks=result.frame.series.map(layer=>{
    if(!inputs.has(layer.id))return layer;
    const glyph=geometry.get(layer.id);
    return {...layer,commands:glyph?.path??[],...(glyph?.fill.length?{nodeCommands:glyph.fill}:{})};
  });
  return freezePlan({...result,frame:{...result.frame,series:marks,observations}});
}
