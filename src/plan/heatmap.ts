import {array,choice,number,record,text,fail,ValidationFailure} from '../internal/data/validation.js';
import {validateHeatmap} from '../heatmap/validate.js';
import {projectHeatmap} from '../heatmap/geometry.js';
import type {AxesPlan} from '../internal/axes/plan.js';
import {ownPlanInput,freezePlan} from './input.js';
import {mapValueColors,validateColorAxis} from './color-scale.js';
import type {PlanHeatmapAxis,PlanHeatmapBand,PlanHeatmapSpec,PlanHeatmapCell,PlanHeatmapSummary,PlanHeatmapFrame,PlanHeatmapObservation,PlanHeatmapOptions,PlanHeatmapResult} from '../public/heatmap-plan-types.js';
import type {PlanCellPaint,PlanCellGeometry} from '../public/cell-types.js';
import type {PlanAnnotation} from '../public/plan-types.js';
import type {PlanColorAxisFrame} from '../public/color-axis-types.js';
import type {BandScale} from '../internal/math/category.js';
const rasterCellLimit=100_000,rasterAxisLimit=512;
export const rasterHeatmapBudget={nodes:rasterCellLimit*8+rasterAxisLimit*5,characters:rasterCellLimit*128};
export function isRasterHeatmap(input:unknown):boolean {
  return input!==null&&typeof input==='object'&&Object.getOwnPropertyDescriptor(input,'family')?.value==='heatmap'&&
    Object.getOwnPropertyDescriptor(input,'raster')?.value===true;
}

function bands(axis:PlanHeatmapAxis,scale:BandScale|null){return scale?axis.values.map((category,index)=>{const band=scale.band(category.id)!;return {id:category.id,index,from:Math.min(band.start,band.end),to:Math.max(band.start,band.end)};}):[];}
function axis(input:unknown,path:string,limit:number):PlanHeatmapAxis {
  const a=record(input,['type','values','reversed'],['type','values'],path);choice(a.type,['category'],path+'.type');
  const values=array(a.values,limit,path+'.values').map((raw,i)=>{const at=path+'.values['+i+']',v=record(raw,['id','label'],['id'],at);return {id:text(v.id,at+'.id',128),...(v.label===undefined?{}:{label:text(v.label,at+'.label',256,true)})};});
  if(a.reversed!==undefined&&typeof a.reversed!=='boolean')fail(path+'.reversed');
  return {type:'category',values,...(a.reversed===undefined?{}:{reversed:a.reversed as boolean})};
}
function rasterBands(axis:PlanHeatmapAxis,length:number,path:string):{bands:PlanHeatmapBand[];ranks:Map<string,number>} {
  const count=axis.values.length,ranks=new Map<string,number>();
  const bands=axis.values.map(({id},index)=>{
    if(ranks.has(id))fail(path+'.values['+index+'].id','DUPLICATE_CATEGORY_ID');
    ranks.set(id,index);
    const position=axis.reversed?count-1-index:index;
    return {id,index,from:position/count*length,to:(position+1)/count*length};
  });
  return {bands,ranks};
}

function rasterFrame(x:PlanHeatmapAxis,y:PlanHeatmapAxis,cells:readonly PlanHeatmapCell[],opacity:number,
  base:Pick<PlanHeatmapFrame,'title'|'description'|'unit'|'width'|'height'|'colorAxis'>, mapping:ReturnType<typeof mapValueColors>):PlanHeatmapResult {
  const columns=rasterBands(x,base.width,'axes.x'),rows=rasterBands(y,base.height,'axes.y');
  const width=columns.bands.length,height=rows.bands.length;
  const occupied=new Uint8Array(width*height),ids=new Set<string>();
  const observations:PlanHeatmapObservation[]=[],annotations:PlanAnnotation[]=[];
  let known=0;
  const summary=cells.map((cell,index):PlanHeatmapSummary=>{
    const path='spec.data['+index+']';
    const row=rows.ranks.get(cell.rowId),column=columns.ranks.get(cell.columnId);
    if(row===undefined||column===undefined)fail(path,'UNKNOWN_CATEGORY');
    if(ids.has(cell.id))fail(path+'.id','DUPLICATE_CELL_ID');
    const key=row*width+column;
    if(occupied[key])fail(path,'DUPLICATE_CELL_COORDINATE');
    occupied[key]=1;
    ids.add(cell.id);
    const rowLabel=y.values[row]!.label??cell.rowId,columnLabel=x.values[column]!.label??cell.columnId;
    const color=mapping.values[index]!,painted=opacity>0;
    if(cell.value!==null)known++;
    if(painted&&cell.value!==null&&color.type!=='missing'){
      const rx=columns.bands[column]!,ry=rows.bands[row]!,cx=(rx.from+rx.to)/2,cy=(ry.from+ry.to)/2;
      observations.push({id:{seriesId:'cells',pointId:cell.id},label:columnLabel+' · '+rowLabel,seriesName:base.title,
        value:cell.value,x:cx,y:cy,color:color.color,heatmap:{rowId:cell.rowId,columnId:cell.columnId,rowLabel,columnLabel,color}});
      const width=rx.to-rx.from,height=ry.to-ry.from;
      if(annotations.length<64&&width>=28&&height>=20)
        annotations.push({x:cx,y:cy,text:String(cell.value),role:'value',box:{width,height,seriesId:'cells'}});
    }
    return {...cell,row,column,rowLabel,columnLabel,color,painted};
  });
  const labels=columns.bands.map((band,index)=>({x:(band.from+band.to)/2,label:x.values[index]!.label??band.id}));
  const yLabels=rows.bands.map((band,index)=>({id:band.id,y:(band.from+band.to)/2,label:y.values[index]!.label??band.id}));
  const frame:PlanHeatmapFrame={...base,schema:'nc-plan/1',family:'heatmap',legend:[],
    series:[{id:'cells',name:base.title,color:'#245DC1'}],observations,annotations,grid:[],labels,yLabels,heatmapData:summary,
    heatmapLayout:{status:!cells.length?'noSource':!known?'allMissing':!observations.length?'noInk':'ready',rowCount:height,
      columnCount:width,sourceCount:cells.length,knownCount:known,missingCount:cells.length-known,
      absentCount:width*height-cells.length,paintedCellCount:opacity>0?cells.length:0,gapRatio:0,opacity,
      raster:true,rows:rows.bands,columns:columns.bands}};
  return freezePlan({status:observations.length?'ok':'empty',frame});
}

/** Projects the existing sparse heatmap mathematics into renderer-independent roles. */
export function planHeatmap(input:PlanHeatmapSpec,inputOptions:PlanHeatmapOptions):PlanHeatmapResult {
  try{
    const raw=record(ownPlanInput(input,isRasterHeatmap(input)?rasterHeatmapBudget:undefined),['family','title','description','unit','axes','data','gapRatio','opacity','colorAxis','raster'],['family','title','axes','data'],'spec');choice(raw.family,['heatmap'],'spec.family');
    if(raw.raster!==undefined&&typeof raw.raster!=='boolean')fail('spec.raster');
    const raster=raw.raster===true,axisLimit=raster?rasterAxisLimit:64,cellLimit=raster?rasterCellLimit:4096;
    const a=record(raw.axes,['x','y'],['x','y'],'spec.axes'),x=axis(a.x,'spec.axes.x',axisLimit),y=axis(a.y,'spec.axes.y',axisLimit);
    if(raster&&x.values.length*y.values.length>cellLimit)fail('spec.axes','RASTER_MATRIX_LIMIT');
    const cells=array(raw.data,cellLimit,'spec.data').map((raw,i):PlanHeatmapCell=>{const at='spec.data['+i+']',c=record(raw,['id','rowId','columnId','value'],['id','rowId','columnId','value'],at);return {id:text(c.id,at+'.id',128),rowId:text(c.rowId,at+'.rowId',128),columnId:text(c.columnId,at+'.columnId',128),value:c.value===null?null:number(c.value,at+'.value')};});
    const title=text(raw.title,'spec.title',200,true),description=raw.description===undefined?'':text(raw.description,'spec.description',1000,true),unit=raw.unit===undefined?'':text(raw.unit,'spec.unit',64,true);
    const gapRatio=raw.gapRatio===undefined?(raster?0:.04):number(raw.gapRatio,'spec.gapRatio',0,.5),opacity=raw.opacity===undefined?1:number(raw.opacity,'spec.opacity',0,1),scale=validateColorAxis(raw.colorAxis);
    if(raster&&gapRatio!==0)fail('spec.gapRatio','RASTER_REQUIRES_GAPLESS_CELLS');
    const options=record(ownPlanInput(inputOptions),['width','height','hiddenSeriesIds','stacking','viewport','references'],['width','height'],'options');
    for(const key of ['stacking','viewport','references'])if(options[key]!==undefined)fail('options.'+key,'UNSUPPORTED_HEATMAP_OPTION');
    if(options.hiddenSeriesIds!==undefined&&array(options.hiddenSeriesIds,0,'options.hiddenSeriesIds').length)fail('options.hiddenSeriesIds','NO_SERIES_VISIBILITY');
    const width=number(options.width,'options.width',64,10000),height=number(options.height,'options.height',64,10000);
    const mapping=mapValueColors(cells.map(c=>c.value),scale,cellLimit);
    const colorAxis:PlanColorAxisFrame=scale.type==='continuous'?{type:'continuous',domain:mapping.domain,domainSource:scale.domain?'explicit':mapping.domain?'source':'none',stops:scale.stops,missingColor:scale.missingColor}:{type:'classes',classes:mapping.classes,missingColor:scale.missingColor,unclassifiedColor:scale.unclassifiedColor};
    if(raster)return rasterFrame(x,y,cells,opacity,{title,description,unit,width,height,colorAxis},mapping);
    const checked=validateHeatmap({family:'heatmap',title,axes:{x,y},data:cells,gapRatio});if(checked.status==='invalid')return checked;
    const data=checked.value;
    // The native transport allocates labels outside this plot; the existing geometry
    // consumes only this canonical plot and its tooSmall flag, not text metrics.
    const emptyAxis={domain:null,ticks:[],labels:[],interval:null,target:0} as const;
    const axes:AxesPlan={plot:{x:0,y:0,width,height},tooSmall:!x.values.length||!y.values.length,x:emptyAxis,y:emptyAxis,mapX:()=>null,mapY:()=>null,xTitle:null,yTitle:null,font:{family:'sans-serif',size:14,weight:400},direction:'ltr'};
    const projected=projectHeatmap(data,axes);if(projected.status==='invalid')return projected;
    const projection=projected.value,paint:PlanCellPaint[]=[],observations:PlanHeatmapObservation[]=[],summary:PlanHeatmapSummary[]=[],annotations:PlanAnnotation[]=[];
    let known=0;
    for(let i=0;i<cells.length;i++){
      const cell=cells[i]!,target=projection.byId.get(cell.id),color=mapping.values[i]!,row=data.rows.get(cell.rowId)!,column=data.columns.get(cell.columnId)!,rowLabel=data.rowLabels.get(cell.rowId)!,columnLabel=data.columnLabels.get(cell.columnId)!;
      const painted=!!target&&opacity>0;
      if(cell.value!==null)known++;
      summary.push({...cell,row,column,rowLabel,columnLabel,color,painted});
      if(!painted||!target)continue;
      const geometry:PlanCellGeometry={type:'polygon',vertices:[{x:target.x,y:target.y},{x:target.x+target.width,y:target.y},{x:target.x+target.width,y:target.y+target.height},{x:target.x,y:target.y+target.height}]};
      paint.push({pointId:cell.id,color:color.color,opacity,geometry});
      if(cell.value===null||color.type==='missing')continue;
      const label=columnLabel+' · '+rowLabel;
      observations.push({id:{seriesId:'cells',pointId:cell.id},label,seriesName:title,value:cell.value,x:target.cx,y:target.cy,color:color.color,hit:geometry,heatmap:{rowId:cell.rowId,columnId:cell.columnId,rowLabel,columnLabel,color}});
      if(annotations.length<64&&target.width>=28&&target.height>=20)annotations.push({x:target.cx,y:target.cy,text:String(cell.value),role:'value',box:{width:target.width,height:target.height,seriesId:'cells'}});
    }
    const labels=x.values.map(v=>({x:projection.xScale?.band(v.id)?.center??0,label:data.columnLabels.get(v.id)!})),yLabels=y.values.map(v=>({id:v.id,y:projection.yScale?.band(v.id)?.center??0,label:data.rowLabels.get(v.id)!}));
    const frame:PlanHeatmapFrame={schema:'nc-plan/1',family:'heatmap',title,description,unit,width,height,legend:[],series:[{id:'cells',name:title,color:'#245DC1',cells:paint}],observations,annotations,grid:[],labels,yLabels,colorAxis,heatmapData:summary,heatmapLayout:{status:!cells.length?'noSource':!known?'allMissing':!observations.length?'noInk':'ready',rowCount:y.values.length,columnCount:x.values.length,sourceCount:cells.length,knownCount:known,missingCount:cells.length-known,absentCount:x.values.length*y.values.length-cells.length,paintedCellCount:paint.length,gapRatio,opacity,rows:bands(y,projection.yScale),columns:bands(x,projection.xScale)}};
    return freezePlan({status:observations.length?'ok':'empty',frame});
  }catch(error){return error instanceof ValidationFailure?{status:'invalid',diagnostic:error.diagnostic}:{status:'invalid',diagnostic:{code:'INVALID_CONFIG',reason:'BAD_SPEC',path:'spec',message:error instanceof Error?error.message:'BAD_SPEC'}};}
}
