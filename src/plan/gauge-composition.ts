import {array,choice,color,fail,number,optional,record,text,ValidationFailure} from '../internal/data/validation.js';
import {createLinearScale} from '../internal/math/linear.js';
import {selectNumericTicks} from '../internal/math/numeric-ticks.js';
import {polar,sectorPath,type RadialFrame} from '../internal/geometry/radial-sector.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import type {GaugeTarget} from '../public/gauge-types.js';
import type {PlanCircle,PlanCommand,PlanFrame,PlanObservation,PlanResult,PlanSeries} from '../public/plan-types.js';
import type {PlanCircularOptions} from '../public/circular-plan-types.js';
import type {PlanGaugeCompositionSpec,PlanGaugeReading,PlanGaugeReadingFrame,PlanGaugeReadingStyle} from '../public/gauge-composition-types.js';
import {freezePlan} from './input.js';
import {invalidPlan} from './diagnostics.js';

const turn=2*Math.PI;
const marksPrefix='gauge:';

function parseReading(raw:unknown,path:string):PlanGaugeReading {
  const reading=record(raw,['id','label','value','domain','unit','target'],['id','label','value','domain'],path);
  const id=text(reading.id,path+'.id',96);
  if(id.startsWith(marksPrefix))fail(path+'.id','RESERVED_GAUGE_ID');
  const label=text(reading.label,path+'.label',80);
  const domain=array(reading.domain,2,path+'.domain');
  if(domain.length!==2)fail(path+'.domain','BAD_GAUGE_DOMAIN');
  const min=number(domain[0],path+'.domain[0]'),max=number(domain[1],path+'.domain[1]');
  if(!(max>min))fail(path+'.domain','BAD_GAUGE_DOMAIN');
  const value=reading.value===null?null:number(reading.value,path+'.value');
  optional(reading,'unit',(v,p)=>text(v,p,32,true),path);
  const unit=reading.unit as string|undefined;
  let target:GaugeTarget|undefined;
  if(Object.hasOwn(reading,'target')){
    const rawTarget=record(reading.target,['value','label'],['value'],path+'.target');
    const targetValue=number(rawTarget.value,path+'.target.value');
    const targetLabel=Object.hasOwn(rawTarget,'label')?text(rawTarget.label,path+'.target.label',80):undefined;
    target={value:targetValue,...(targetLabel!==undefined?{label:targetLabel}:{})};
  }
  return {id,label,value,domain:[min,max],...(unit!==undefined?{unit}:{}),...(target?{target}:{})};
}

function parseStyles(raw:unknown,ids:ReadonlySet<string>):ReadonlyMap<string,PlanGaugeReadingStyle> {
  const result=new Map<string,PlanGaugeReadingStyle>();
  if(raw===undefined)return result;
  for(const [index,entry]of array(raw,6,'options.circular.gaugeReadings').entries()){
    const path='options.circular.gaugeReadings['+index+']';
    const style=record(entry,['id','thickness','ends','tickCount','radiusRatio','trackColor','targetColor'],['id'],path);
    const id=text(style.id,path+'.id',96);
    if(!ids.has(id)||result.has(id))fail(path+'.id','UNKNOWN_OR_REPEATED_GAUGE_READING');
    optional(style,'thickness',(v,p)=>number(v,p,.1,1),path);
    optional(style,'ends',(v,p)=>choice(v,['square','round'],p),path);
    optional(style,'radiusRatio',(v,p)=>number(v,p,.2,1),path);
    optional(style,'trackColor',color,path);
    optional(style,'targetColor',color,path);
    if(Object.hasOwn(style,'tickCount')){
      const count=number(style.tickCount,path+'.tickCount',0,12);
      if(count===1||!Number.isInteger(count))fail(path+'.tickCount','BAD_GAUGE_TICK_COUNT');
    }
    result.set(id,style as unknown as PlanGaugeReadingStyle);
  }
  return result;
}

function ring(id:string,name:string,color:string,frame:RadialFrame,start:number,span:number,rounded:boolean,pointId?:string):PlanSeries {
  const end=start+span;
  const path=span===turn?sectorPath(frame,0,turn):sectorPath(frame,start,end);
  if(path.status==='invalid')throw new ValidationFailure(path.diagnostic);
  const circles:PlanCircle[]=[];
  if(rounded&&span>0&&span<turn){
    const middle=(frame.radius+frame.innerRadius)/2,radius=(frame.radius-frame.innerRadius)/2;
    for(const angle of [start,end]){
      const {x:cx,y:cy}=polar(frame,middle,angle);
      circles.push({cx,cy,radius,...(pointId!==undefined?{pointId}:{})});
    }
  }
  return {id,name,color,commands:path.value,fill:true,...(circles.length?{circles}:{})};
}

interface GaugeSweep {readonly from:number;readonly span:number;readonly startAngle:number;readonly endAngle:number;}

export function planGaugeComposition(spec:PlanGaugeCompositionSpec,config:PlanCircularOptions,side:number,sweep:GaugeSweep,hidden:readonly string[]):PlanResult {
  try{
    const raw=record(spec,['family','title','description','preset','readings'],['family','title','readings'],'spec');
    const title=text(raw.title,'title',200),description=raw.description===undefined?'':text(raw.description,'description',1000,true);
    optional(raw,'preset',(v,p)=>choice(v,['arc','ring'],p),'spec');
    const readings=array(raw.readings,6,'readings').map((v,i)=>parseReading(v,'readings['+i+']'));
    if(!readings.length)fail('readings','GAUGE_READINGS_REQUIRED');
    const ids=new Set<string>();
    for(const [index,reading]of readings.entries()){
      if(ids.has(reading.id))fail('readings['+index+'].id','DUPLICATE_ID');
      ids.add(reading.id);
    }
    if(hidden.some(id=>!ids.has(id)))return invalidPlan('UNKNOWN_SERIES','options.hiddenSeriesIds');
    const styles=parseStyles(config.gaugeReadings,ids),mode=config.gaugeStyle??'solid';
    const rows=Math.ceil(readings.length/3);
    const readoutTop=Math.max(side*.45,side-rows*34-2),cx=side/2,cy=readoutTop/2,radius=Math.min(side*.4,readoutTop*.45);
    const frame:RadialFrame={cx,cy,radius,innerRadius:radius*.28};
    const palette=defaultPalette('light',false).series,slot=(radius-frame.innerRadius)/readings.length;
    const legend=readings.map((reading,i)=>({id:reading.id,name:reading.label,color:palette[i]!,visible:!hidden.includes(reading.id)}));
    const series:PlanSeries[]=[],observations:PlanObservation[]=[],result:PlanGaugeReadingFrame[]=[];
    const {from,span,startAngle,endAngle}=sweep;
    for(const [index,reading]of readings.entries()){
      const {id,label,value,domain,target}=reading,presentation=styles.get(id),item=legend[index]!,hidden=!item.visible;
      const scale=createLinearScale(domain,[0,1],true);
      if(scale.status==='invalid')return scale;
      const fraction=value===null?null:scale.value.map(value);
      if(value!==null&&fraction===null)return invalidPlan('UNREPRESENTABLE_GAUGE','readings['+index+'].value');
      const state=value===null?'missing':value<domain[0]?'under':value>domain[1]?'over':'within';
      const angle=fraction===null?null:from+span*fraction;
      const targetOutside=target!==undefined&&(target.value<domain[0]||target.value>domain[1]);
      const ticks:{value:number;x:number;y:number}[]=[];
      result.push({...reading,color:item.color,hidden,state,targetOutside,angle,ticks});
      if(hidden)continue;
      const centre=radius-slot*(index+.5),thickness=(presentation?.thickness??.76)*slot;
      const track={...frame,radius:centre+thickness/2,innerRadius:centre-thickness/2};
      let anchor={x:cx,y:cy},hit:PlanObservation['hit'];
      if(mode==='solid'){
        const rounded=presentation?.ends==='round';
        series.push(ring(marksPrefix+'track:'+id,label,presentation?.trackColor??'#dbe4ef',track,from,span,rounded));
        if(fraction!==null&&fraction>0){
          series.push(ring(id,label,item.color,track,from,span*fraction,rounded,'value'));
          anchor=polar(frame,centre,from+span*fraction*.5);
          hit={type:'sector',...track,start:from,end:angle!};
        }else anchor=polar(frame,centre,from);
      }else{
        const lineColor=presentation?.trackColor??'#718299',tickCount=presentation?.tickCount??config.tickCount??5;
        if(tickCount){
          const scaleTicks=selectNumericTicks(domain,{nice:false,targetCount:tickCount});
          if(scaleTicks.status==='invalid')return scaleTicks;
          const commands:PlanCommand[]=[];
          for(const tick of scaleTicks.value.ticks){
            if(span===turn&&tick===domain[1])continue;
            const theta=from+span*scale.value.map(tick)!;
            commands.push({type:'M',...polar(frame,track.radius,theta)},{type:'L',...polar(frame,track.radius-Math.min(4,thickness/3),theta)});
            ticks.push({value:tick,...polar(frame,track.innerRadius+thickness*.25,theta)});
          }
          series.push({id:marksPrefix+'scale:'+id,name:label,color:lineColor,commands});
        }
        if(angle!==null){
          const length=radius*(presentation?.radiusRatio??Math.max(.35,centre/radius)),half=radius*.025;
          anchor=polar(frame,length,angle);
          const left=polar(frame,half,angle-Math.PI/2),right=polar(frame,half,angle+Math.PI/2);
          const vertices=[left,anchor,right];
          series.push({id,name:label,color:item.color,commands:[{type:'M',...left},{type:'L',...anchor},{type:'L',...right},{type:'Z'}],fill:true});
          hit={type:'polygon',vertices};
        }
      }
      if(target&&!targetOutside){
        const theta=from+span*scale.value.map(target.value)!;
        series.push({id:marksPrefix+'target:'+id,name:target.label??label,color:presentation?.targetColor??'#263953',
          commands:[{type:'M',...polar(frame,track.innerRadius,theta)},{type:'L',...polar(frame,track.radius,theta)}]});
      }
      if(value!==null)observations.push({id:{seriesId:id,pointId:'value'},label,seriesName:label,value,...anchor,color:item.color,...(hit?{hit}:{})});
    }
    if(mode==='needle'&&observations.length)series.push({id:marksPrefix+'hub',name:title,color:'#263953',circles:[{cx,cy,radius:radius*.048}]});
    const output:PlanFrame={schema:'nc-plan/1',family:'gauge',width:side,height:side,title,description,unit:'',legend,series,observations,labels:[],grid:[],
      gaugeComposition:{style:mode,cx,cy,radius,startAngle,endAngle,readoutTop,readings:result}};
    return freezePlan({status:observations.length?'ok':'empty',frame:output});
  }catch(error){
    if(error instanceof ValidationFailure)return {status:'invalid',diagnostic:error.diagnostic};
    return invalidPlan('BAD_GAUGE_COMPOSITION','spec');
  }
}
