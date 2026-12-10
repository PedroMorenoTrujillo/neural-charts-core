import { invalidPlan } from './diagnostics.js';
import {validateScatter} from '../scatter/validate.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import {planAdditional,type ScatterFrameContext,type ScatterFrameTransform} from './additional.js';
import {describePolynomialRegression,describeRegression} from './regression-statistics.js';
import {clipSourceSegment} from './contour-clip.js';
import {validatePlanReferences} from './references.js';
import {freezePlan} from './input.js';
import type {PlanRegressionSpec,PlanRegressionModel,PlanRegressionValue} from '../public/regression-plan-types.js';
import type {PlanCommand,PlanFrame,PlanOptions,PlanResult,PlanScatterSpec,PlanObservation,PlanSeries} from '../public/plan-types.js';
interface Fit{readonly summary:PlanRegressionModel;readonly predict?:(x:number)=>number;readonly criticalX?:readonly number[];readonly name:string;readonly color:string;}

type CurvePoint={readonly pixel:Readonly<{x:number;y:number}>;readonly original:Readonly<{x:number;y:number}>};

function modelObservation(model:PlanRegressionModel):PlanRegressionValue{
  return {type:'fit',modelId:model.sourceSeriesId,...(model.fitDegree===undefined?{}:{fitDegree:model.fitDegree})};
}

function paintPolynomial(fit:Fit,context:ScatterFrameContext,paint:PlanSeries[],observations:PlanObservation[]):void{
  const model=fit.summary;
  if(model.status!=='polynomial-ready'||!fit.predict)return;
  const min=Math.max(model.minX,context.xDomain[0]),max=Math.min(model.maxX,context.xDomain[1]);
  if(!(max>min))return;
  const steps=Math.max(32,Math.min(192,Math.ceil(context.plot.width/4))), xs=new Set([min,max]);
  for(let i=1;i<steps;i++)xs.add(min*(1-i/steps)+max*(i/steps));
  for(const x of fit.criticalX??[])if(x>min&&x<max)xs.add(x);
  const points=[...xs].sort((a,b)=>a-b).map(x=>({x,y:fit.predict!(x)}));
  const commands:PlanCommand[]=[], targets:CurvePoint[]=[];
  const project=(original:CurvePoint['original']):CurvePoint=>({original,pixel:{x:context.mapX(original.x)!,y:context.mapY(original.y)!}});
  let latest:CurvePoint|undefined, distance=0;
  for(let i=1;i<points.length;i++){
    const clipped=clipSourceSegment({start:points[i-1]!,end:points[i]!},context.xDomain,context.yDomain);
    if(!clipped)continue;
    const a=project(clipped[0]),b=project(clipped[1]);
    const length=Math.hypot(b.pixel.x-a.pixel.x,b.pixel.y-a.pixel.y);
    if(!Number.isFinite(length))throw Error('UNREPRESENTABLE_REGRESSION_GEOMETRY');
    if(!length)continue;
    if(!latest||latest.pixel.x!==a.pixel.x||latest.pixel.y!==a.pixel.y){
      commands.push({type:'M',...a.pixel});
      targets.push(a);
      distance=0;
    }
    commands.push({type:'L',...b.pixel});
    if((distance+=length)>=24){targets.push(b);distance=0;}
    latest=b;
  }
  if(!latest)return;
  const last=targets.at(-1);
  if(last?.pixel.x!==latest.pixel.x||last.pixel.y!==latest.pixel.y)targets.push(latest);
  paint.push({id:model.fitSeriesId,name:fit.name,color:fit.color,commands});
  for(const [index,{pixel,original}]of targets.entries()){
    const pointId=index===0?'start':index===targets.length-1?'end':'curve:'+index;
    observations.push({id:{seriesId:model.fitSeriesId,pointId},label:fit.name,seriesName:fit.name,value:original.y,xValue:original.x,
      ...pixel,color:fit.color,regression:modelObservation(model),hit:{type:'circle',cx:pixel.x,cy:pixel.y,radius:8}});
  }
}
/** Derived OLS and original scatter points share the same numeric frame. */
export function planRegression(spec:PlanRegressionSpec,options:PlanOptions):PlanResult{
  if(Object.keys(spec).some(k=>!['family','title','description','axes','series','regressionDegree','regressionDegrees'].includes(k))||!Array.isArray(spec.series)||spec.series.length>8)return invalidPlan('BAD_REGRESSION_SOURCE','spec');
  const {regressionDegree,regressionDegrees,...input}=spec;
  const degree=regressionDegree===undefined?1:regressionDegree;
  if(degree!==1&&degree!==2&&degree!==3)return invalidPlan('BAD_REGRESSION_DEGREE','spec.regressionDegree');
  if(regressionDegrees!==undefined&&(regressionDegree!==undefined||!Array.isArray(regressionDegrees)||
    regressionDegrees.length<1||regressionDegrees.length>3||new Set(regressionDegrees).size!==regressionDegrees.length||
    [...regressionDegrees].some(value=>value!==1&&value!==2&&value!==3)))return invalidPlan('BAD_REGRESSION_DEGREES','spec.regressionDegrees');
  const degrees=regressionDegrees??[degree],hidden=options.hiddenSeriesIds??[],hiddenIds=new Set(hidden);
  let count=0;
  for(const s of spec.series){
    if(!s||Object.keys(s).some(k=>!['id','name','color','data'].includes(k))||typeof s.id!=='string'||s.id.length>96||s.id.startsWith('ols:')||typeof s.name!=='string'||s.name.length>190||!Array.isArray(s.data)||(count+=s.data.length)>4096)return invalidPlan('REGRESSION_SOURCE_LIMIT','series');
    for(const p of s.data)if(!p||Object.keys(p).some(k=>!['id','x','y'].includes(k))||typeof p.id!=='string'||p.id.length>96)return invalidPlan('BAD_REGRESSION_SAMPLE','series.data');
  }
  const checked=validateScatter({...input,family:'scatter'});if(checked.status==='invalid')return checked;
  const source=checked.value,palette=defaultPalette('light',false).series,fits:Fit[]=[];
  const series:PlanScatterSpec['series'][number][]=source.series.map(s=>({id:s.id,name:s.name,...(s.color?{color:s.color}:{}),data:s.data.map(p=>({id:p.id,x:p.x,y:p.y}))}));
  const carrierIds=new Set<string>();
  for(const [i,s]of source.series.entries()){
    const pairs:{x:number;y:number}[]=[];for(const p of s.data)if(p.x!==null&&p.y!==null)pairs.push({x:p.x,y:p.y});
    const missing=s.data.length-pairs.length;
    const extents:{id:string;x:number;y:number}[]=[];
    for (const [rank, fitDegree] of degrees.entries()) {
      const calculation=fitDegree===1?describeRegression(s.id,pairs,missing):describePolynomialRegression(s.id,pairs,missing,fitDegree);
      if(calculation.status==='invalid')return invalidPlan(calculation.reason,'series['+i+']');
      const summary=regressionDegrees ? {...calculation.summary,fitSeriesId:'ols:'+fitDegree+':'+s.id,fitDegree} : calculation.summary;
      const name=(fitDegree===1&&!regressionDegrees?'OLS · ':'OLS '+fitDegree+' · ')+s.name;
      const color=palette[(i+rank+1)%palette.length]!,{criticalX,predict}=calculation;
      fits.push({summary,...(predict?{predict}:{}),...(criticalX?{criticalX}:{}),name,color});
      if(summary.status!=='ready'&&summary.status!=='polynomial-ready')continue;
      const endpoints=[summary.minX,...(criticalX??[]),summary.maxX];
      if (regressionDegrees) {
        if (!hiddenIds.has(summary.fitSeriesId)) {
          for (const [index,x] of endpoints.entries()) extents.push({id:fitDegree+':'+index,x,y:predict!(x)});
        }
      } else {
        series.push({id:summary.fitSeriesId,name,color,data:endpoints.map((x,index)=>({
          id:summary.status==='ready'?(index===0?'start':'end'):String(index),x,y:predict!(x),
        }))});
      }
    }
    // The scatter planner needs fitted extrema for its numeric domains. One
    // internal series per source keeps its bounded input independent of model count.
    if (extents.length) {
      const id='ols:extent:'+s.id;
      carrierIds.add(id);
      series.push({id,name:s.name,data:extents});
    }
  }
  const knownIds=new Set(fits.flatMap(f=>[f.summary.sourceSeriesId,f.summary.fitSeriesId]));
  if(hidden.some(id=>!knownIds.has(id)))return invalidPlan('UNKNOWN_REGRESSION_SERIES','options.hiddenSeriesIds');
  const availableIds=new Set(series.map(s=>s.id)),scatter:PlanScatterSpec={family:'scatter',title:source.title,...(source.description===undefined?{}:{description:source.description}),axes:source.axes,series};
  const references=validatePlanReferences(options.references,scatter);if(references.status==='invalid')return references;
  const fitIds=new Set([...fits.map(f=>f.summary.fitSeriesId),...carrierIds]);
  const layout={method:'ordinary-least-squares' as const,models:fits.map(f=>f.summary),...(regressionDegrees?{degrees:regressionDegrees}:degree===1?{}:{degree})};
  const publicLegend = (legend:PlanFrame['legend']):PlanFrame['legend']=>regressionDegrees?[
    ...legend.filter(item=>!carrierIds.has(item.id)),
    ...fits.flatMap(({summary,name,color})=>summary.status==='ready'||summary.status==='polynomial-ready'?
      [{id:summary.fitSeriesId,name,color,visible:!hiddenIds.has(summary.fitSeriesId)}]:[]),
  ]:legend;
  const transform:ScatterFrameTransform=(frame,context)=>{
    const sampleObservations:PlanObservation[]=frame.observations.filter(p=>!fitIds.has(p.id.seriesId)).map(p=>({...p,regression:{type:'sample',modelId:p.id.seriesId}}));
    const samplePaint=frame.series.filter(s=>!fitIds.has(s.id));
    const observations:PlanObservation[]=regressionDegrees?[]:sampleObservations,paint:PlanSeries[]=regressionDegrees?[]:samplePaint;
    for(const fit of fits){const model=fit.summary;if(hiddenIds.has(model.fitSeriesId))continue;
      if(model.status==='polynomial-ready'){paintPolynomial(fit,context,paint,observations);continue;}
      if(model.status!=='ready')continue;
      const clipped=clipSourceSegment({start:{x:model.minX,y:fit.predict!(model.minX)},end:{x:model.maxX,y:fit.predict!(model.maxX)}},context.xDomain,context.yDomain);if(!clipped)continue;
      const a={x:context.mapX(clipped[0].x)!,y:context.mapY(clipped[0].y)!},b={x:context.mapX(clipped[1].x)!,y:context.mapY(clipped[1].y)!};if(![a.x,a.y,b.x,b.y].every(Number.isFinite))throw Error('UNREPRESENTABLE_REGRESSION_GEOMETRY');const length=Math.hypot(b.x-a.x,b.y-a.y);if(!length)continue;
      const nx=-(b.y-a.y)/length*12,ny=(b.x-a.x)/length*12,vertices=[{x:a.x+nx,y:a.y+ny},{x:b.x+nx,y:b.y+ny},{x:b.x-nx,y:b.y-ny},{x:a.x-nx,y:a.y-ny}];
      paint.push({id:model.fitSeriesId,name:fit.name,color:fit.color,commands:[{type:'M',...a},{type:'L',...b}]});
      const steps=regressionDegrees?Math.min(192,Math.max(1,Math.ceil(length/20))):1;
      for(let index=0;index<=steps;index++){
        const t=index/steps, x=a.x*(1-t)+b.x*t,y=a.y*(1-t)+b.y*t;
        const first=clipped[0],last=clipped[1];
        const xValue=first.x*(1-t)+last.x*t,value=first.y*(1-t)+last.y*t;
        const pointId=index===0?'start':index===steps?'end':'curve:'+index;
        observations.push({id:{seriesId:model.fitSeriesId,pointId},label:fit.name,seriesName:fit.name,value,xValue,x,y,color:fit.color,
          regression:modelObservation(model),hit:regressionDegrees?{type:'circle',cx:x,cy:y,radius:8}:{type:'polygon',vertices}});
      }
    }
    return {...frame,family:'regression',regression:layout,legend:publicLegend(frame.legend),
      series:regressionDegrees?[...paint,...samplePaint]:paint,observations:regressionDegrees?[...observations,...sampleObservations]:observations};
  };
  const result=planAdditional(scatter,options.width,options.height,hidden.filter(id=>availableIds.has(id)),options.viewport,references.value,transform);
  if(result.status==='invalid')return result;
  return result.frame.family==='regression'?result:freezePlan({status:result.status,frame:{...result.frame,family:'regression',regression:layout,legend:publicLegend(result.frame.legend)}});
}
