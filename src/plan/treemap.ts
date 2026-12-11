import { invalidPlan } from './diagnostics.js';
import {validateTreemap} from '../treemap/validate.js';
import {TREE_NODE_LIMIT} from '../treemap/hierarchy.js';
import {projectTreemap} from '../treemap/geometry.js';
import {treeColors} from '../treemap/color.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import {createLinearScale} from '../internal/math/linear.js';
import {number,record,ValidationFailure} from '../internal/data/validation.js';
import {mapValueColors,validateColorAxis} from './color-scale.js';
import {freezePlan} from './input.js';
import type {PlanContinuousColorAxisFrame} from '../public/color-axis-types.js';
import type {PlanTreemapSpec,PlanTreemapColorAxisSpec,PlanOptions,PlanResult,PlanSeries,PlanObservation,PlanAnnotation,PlanBar} from '../public/plan-types.js';

function treemapColorAxis(input:PlanTreemapColorAxisSpec, values:readonly (number|null)[], capacity:number) {
  const {midpoint,...rawScale}=record(input,['type','stops','domain','missingColor','midpoint'],['type','stops','missingColor'],'spec.colorAxis');
  const scale=validateColorAxis(rawScale);
  if(scale.type!=='continuous')throw new RangeError('Expected a continuous color axis');
  let marker:PlanContinuousColorAxisFrame['midpoint'];
  let stops=scale.stops;
  if(midpoint!==undefined){
    const value=number(midpoint,'spec.colorAxis.midpoint'), domain=scale.domain;
    if(!domain||value<=domain[0]||value>=domain[1])throw new RangeError('Color midpoint requires a domain containing the midpoint');
    const normalizer=createLinearScale(domain,[0,1],false);
    if(normalizer.status==='invalid')throw new RangeError('Invalid color domain');
    const at=normalizer.value.map(value);
    if(at===null||at<=0||at>=1)throw new RangeError('Unrepresentable color midpoint');
    marker={value,at};
    stops=stops.map(stop=>({...stop,at:stop.at<=.5?2*stop.at*at:at+(2*stop.at-1)*(1-at)}));
  }
  const mapping=mapValueColors(values,{...scale,stops},capacity);
  const axis:PlanContinuousColorAxisFrame={
    type:'continuous',domain:mapping.domain,domainSource:scale.domain?'explicit':mapping.domain?'source':'none',
    stops,missingColor:scale.missingColor,...(marker?{midpoint:marker}:{}),
  };
  return {axis, values:mapping.values};
}

/** Hierarchy validation, compensated totals and squarified tiling remain owned. */
export function planTreemap(spec:PlanTreemapSpec,options:PlanOptions):PlanResult{
  if(options.hiddenSeriesIds?.length)return invalidPlan('TREEMAP_HAS_NO_VISIBILITY_LEGEND','options.hiddenSeriesIds');
  const {colorAxis,...tree}=spec;
  const checked=validateTreemap(tree);if(checked.status==='invalid')return checked;
  const data=checked.value,nodes=data.hierarchy.nodes;
  const capacity=Math.min(options.capacity?.points??512,TREE_NODE_LIMIT);
  if(nodes.length>capacity||nodes.some(node=>node.depth>16))return invalidPlan('NATIVE_TREE_LIMIT','root');
  for(const record of nodes){if((record.node.label?.length??0)>200)return invalidPlan('LABEL_LIMIT','root.label');if(Object.hasOwn(record.node,'datum'))return invalidPlan('UNSUPPORTED_TREE_FIELD','root');}
  const root=nodes[0]!;
  const tooManyGroups=new Set(nodes.map(node=>node.groupId)).size>16;
  const flatGroup=tooManyGroups&&options.capacity?.points!==undefined&&root.children.every(index=>nodes[index]!.children.length===0)
    ?root.node.id:undefined;
  if(tooManyGroups&&!flatGroup)return invalidPlan('TREE_GROUP_LIMIT','root.children');
  let quantitative:ReturnType<typeof treemapColorAxis>|undefined;
  if(colorAxis!==undefined){
    try { quantitative=treemapColorAxis(colorAxis,nodes.map(node=>node.node.colorValue??null),capacity); }
    catch(error) {
      if(error instanceof ValidationFailure)return {status:'invalid',diagnostic:error.diagnostic};
      return invalidPlan('INVALID_TREEMAP_COLOR_AXIS','spec.colorAxis');
    }
  }
  const {width,height}=options,palette=defaultPalette('light',false),colors=treeColors(data,palette);if(colors.status==='invalid')return colors;
  const projected=projectTreemap(data.hierarchy,{x:4,y:4,width:width-8,height:height-8},12,true);if(projected.status==='invalid')return projected;
  const p=projected.value,groups=new Map<string,{id:string;name:string;color:string;bars:PlanBar[]}>(),observations:PlanObservation[]=[],annotations:PlanAnnotation[]=[];
  for(const target of p.targets){
    const record=target.record,node=record.node,branch=node.children!==undefined;
    if(!branch&&node.value===null)continue;
    const groupId=flatGroup??record.groupId;
    let group=groups.get(groupId);
    if(!group){const parent=nodes[data.hierarchy.byId.get(groupId)!]!;group={id:groupId,name:parent.node.label??parent.node.id,color:record.parent===null?'#DDE5EF':colors.value.color(record),bars:[]};groups.set(group.id,group);}
    const label=node.label??node.id,value=branch?record.weight:node.value!;
    const metric=branch?undefined:quantitative?.values[record.index];
    observations.push({id:{seriesId:group.id,pointId:node.id},label,seriesName:group.name,value,x:target.anchor.x,y:target.anchor.y,
      color:metric?.color??group.color,treemap:{depth:record.depth,
        ...(!branch&&Object.hasOwn(node,'colorValue')?{colorValue:node.colorValue??null}:{}),...(metric?{color:metric}:{})},
      ...(branch?{subtotal:true}:{}),...(record.missing?{incomplete:true}:{})});
    const rect=target.paint;
    if(rect&&rect.width>0&&rect.height>0)group.bars.push({pointId:node.id,...rect});
    const box=target.header??(!branch?rect:null);
    if(box&&box.width>=36&&box.height>=18&&annotations.length<64)annotations.push({x:box.x+box.width/2,y:box.y+box.height/2,text:label,role:'label',box:{width:box.width,height:Math.min(24,box.height),seriesId:group.id,pointId:node.id}});
  }
  const series:PlanSeries[]=[...groups.values()];
  return freezePlan({status:nodes[0]!.weight>0?'ok':'empty',frame:{schema:'nc-plan/1',family:'treemap',title:spec.title,description:spec.description??'',unit:'',width,height,series,observations,annotations,legend:[],grid:[],labels:[],...(quantitative?{colorAxis:quantitative.axis}:{})}});
}
