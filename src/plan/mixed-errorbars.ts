import {array,choice,color,fail,number,record,text,ValidationFailure} from '../internal/data/validation.js';
import {invalid,ok,type Result} from '../internal/diagnostics.js';
import type {Plot} from '../internal/layout/frame.js';
import type {BandScale} from '../internal/math/category.js';
import type {Domain} from '../internal/math/domain.js';
import type {PlanMixedErrorbarLayout,PlanMixedErrorbarSeries} from '../public/mixed-range-plan-types.js';
import type {PlanCommand,PlanLegendItem,PlanMixedSpec,PlanObservation,PlanSeries} from '../public/plan-types.js';

interface MixedErrorbars {
  readonly scalar:Readonly<Record<string,unknown>>;
  readonly errors:readonly PlanMixedErrorbarSeries[];
  readonly layout:PlanMixedErrorbarLayout;
  readonly capWidth:number;
}
type Slot = Readonly<{center:number;width:number}>;

export function prepareMixedErrorbars(spec:PlanMixedSpec):Result<MixedErrorbars>{
  try{
    const root=record(spec,['family','title','description','axes','series','groupGap','barGap','maxBarWidth','capWidth'],
      ['family','title','axes','series'],'spec');
    const axes=record(root.axes,['x','y'],['x','y'],'axes');
    const axis=record(axes.x,['type','values','title','grid','ticks','labels'],['type','values'],'axes.x');
    if(axis.type!=='category')fail('axes.x','MIXED_ERRORBAR_REQUIRES_CATEGORY_X');
    const categoryIds=new Set(array(axis.values,64,'axes.x.values').map((raw,i)=>{
      const path='axes.x.values['+i+']';
      return text(record(raw,['id','label'],['id'],path).id,path+'.id',64);
    }));
    const ids=new Set<string>(),scalar:unknown[]=[],errors:PlanMixedErrorbarSeries[]=[],layout:PlanMixedErrorbarLayout['series'][number][]=[];
    let count=0;
    for(const [i,raw]of array(root.series,16,'series').entries()){
      const path='series['+i+']';
      const candidate=record(raw,['type','id','name','color','data','curve','gaps','markers','dash','linkedTo'],['type','id','name','data'],path);
      const type=choice(candidate.type,['line','area','column','errorbar'],path+'.type');
      const id=text(candidate.id,path+'.id',64),points=array(candidate.data,10000,path+'.data');
      if(ids.has(id))fail(path+'.id','DUPLICATE_SERIES_ID');
      if((count+=points.length)>10000)fail('series.data','RESOURCE_LIMIT');
      ids.add(id);
      layout.push({id,type});
      if(type!=='errorbar'){
        scalar.push(candidate);
        continue;
      }
      if(['curve','gaps','markers','dash'].some(key=>Object.hasOwn(candidate,key)))fail(path,'ERRORBAR_HAS_FIXED_GEOMETRY');
      const pointIds=new Set<string>(),categories=new Set<string>();
      const data=points.map((rawPoint,j)=>{
        const pp=path+'.data['+j+']',point=record(rawPoint,['id','x','low','high'],['id','x','low','high'],pp);
        const id=text(point.id,pp+'.id',64),x=text(point.x,pp+'.x',64);
        if(pointIds.has(id))fail(pp+'.id','DUPLICATE_POINT_ID');
        if(!categoryIds.has(x)||categories.has(x))fail(pp+'.x','UNKNOWN_OR_REPEATED_CATEGORY');
        pointIds.add(id);categories.add(x);
        if((point.low===null)!==(point.high===null))fail(pp,'COMPLETE_RANGE_OR_NULL_PAIR_REQUIRED');
        const low=point.low===null?null:number(point.low,pp+'.low'),high=point.high===null?null:number(point.high,pp+'.high');
        if(low!==null&&high!==null&&high<low)fail(pp,'UNORDERED_STATISTIC');
        return {id,x,low,high};
      });
      errors.push({id,type,name:text(candidate.name,path+'.name'),data,
        ...(candidate.color===undefined?{}:{color:color(candidate.color,path+'.color')}),
        ...(candidate.linkedTo===undefined?{}:{linkedTo:text(candidate.linkedTo,path+'.linkedTo',64)}),
      });
    }
    if(!scalar.length||!errors.length)fail('series','ERRORBAR_AND_SCALAR_SERIES_REQUIRED');
    const scalarIds=new Set(layout.filter(item=>item.type!=='errorbar').map(item=>item.id));
    for(const error of errors)if(error.linkedTo!==undefined&&!scalarIds.has(error.linkedTo))fail('series.linkedTo','UNKNOWN_ERRORBAR_LINK');
    const {capWidth,...rest}=root;
    return ok({scalar:{...rest,series:scalar},errors,layout:{mode:'errorbar',series:layout},
      capWidth:capWidth===undefined?.35:number(capWidth,'capWidth',0,1)});
  }catch(error){
    return error instanceof ValidationFailure?{status:'invalid',diagnostic:error.diagnostic}:invalid('INVALID_CONFIG','BAD_MIXED_ERRORBAR_SOURCE','spec');
  }
}

export function mixedErrorbarExtent(errors:MixedErrorbars|undefined,hidden:ReadonlySet<string>):Domain|null{
  if(!errors)return null;
  let low=Infinity,high=-Infinity;
  for(const series of errors.errors)if(!hidden.has(series.id))for(const point of series.data){
    if(point.low===null||point.high===null)continue;
    low=Math.min(low,point.low);high=Math.max(high,point.high);
  }
  return low===Infinity?null:[low,high];
}

export function mixedErrorbarLegend(
  prepared:MixedErrorbars,scalar:readonly PlanLegendItem[],palette:readonly string[],hidden:ReadonlySet<string>,
):PlanLegendItem[]{
  const known=new Map([...scalar,...prepared.errors.map(({id,name,color})=>({id,name,color,visible:!hidden.has(id)}))].map(item=>[item.id,item]));
  return prepared.layout.series.map(({id},index)=>{
    const item=known.get(id)!;
    return {id,name:item.name,color:item.color??palette[index%palette.length]!,visible:item.visible};
  });
}

interface Projection {
  readonly plot:Plot;
  readonly domain:Domain;
  readonly mapX:(value:string)=>number|null;
  readonly mapY:(value:number)=>number|null;
  readonly bands:BandScale;
  readonly labels:ReadonlyMap<string,string>;
  readonly columns:ReadonlyMap<string,ReadonlyMap<string,Slot>>;
}

export function projectMixedErrorbars(
  prepared:MixedErrorbars,legend:readonly PlanLegendItem[],projection:Projection,
):{series:PlanSeries[];observations:PlanObservation[]}{
  const {plot,domain:[min,max],mapX,mapY,bands,labels,columns}=projection;
  const series:PlanSeries[]=[],observations:PlanObservation[]=[];
  const byId=new Map(legend.map(item=>[item.id,item]));
  for(const error of prepared.errors){
    const item=byId.get(error.id)!;
    if(!item.visible)continue;
    const allCommands:PlanCommand[]=[];
    const linked=error.linkedTo===undefined?undefined:columns.get(error.linkedTo);
    for(const point of error.data){
      const {low,high}=point,band=bands.band(point.x),center=mapX(point.x);
      if(low===null||high===null||!band||center===null||high<min||low>max)continue;
      const slot=linked?.get(point.x)??{center,width:band.width};
      const x=slot.center,half=slot.width*prepared.capWidth/2;
      if(x<plot.x||x>plot.x+plot.width)continue;
      const y1=mapY(Math.max(low,min))!,y2=mapY(Math.min(high,max))!,commands:PlanCommand[]=[];
      const left=Math.max(plot.x,x-half),right=Math.min(plot.x+plot.width,x+half);
      if(y1!==y2)commands.push({type:'M',x,y:y1},{type:'L',x,y:y2});
      if(right>left){
        if(low>=min)commands.push({type:'M',x:left,y:y1},{type:'L',x:right,y:y1});
        if(high<=max&&(y2!==y1||low<min))commands.push({type:'M',x:left,y:y2},{type:'L',x:right,y:y2});
      }
      const label=labels.get(point.x)??point.x;
      allCommands.push(...commands);
      observations.push({id:{seriesId:item.id,pointId:point.id},label,seriesName:item.name,color:item.color,
        x,y:y1/2+y2/2,value:low/2+high/2,lowValue:low,highValue:high,errorbar:{commands},
        group:{key:JSON.stringify(['category',point.x]),label,coordinate:center}});
    }
    series.push({id:item.id,name:item.name,color:item.color,commands:allCommands});
  }
  return {series,observations};
}
