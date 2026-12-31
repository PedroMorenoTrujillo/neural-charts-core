import { planLegend } from './plan-presentation.js';
import { invalidPlan } from './diagnostics.js';
import {validateLine} from '../line/validate.js';
import {validateRadial} from '../radial/validate.js';
import {finiteExtent,normalizeNumericDomain} from '../internal/math/domain.js';
import {selectNumericTicks} from '../internal/math/numeric-ticks.js';
import {createLinearScale} from '../internal/math/linear.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import {polar,sectorPath,type RadialFrame} from '../internal/geometry/radial-sector.js';
import {freezePlan} from './input.js';
import type {PlanRadarSpec,PlanRadarLayer,PlanRadarColumn,PlanPolarSpec,PlanOptions,PlanResult,PlanCommand,PlanSeries,PlanObservation,PlanPolarGrid} from '../public/plan-types.js';

type Category = PlanRadarSpec['axes']['x']['values'][number];
type Projected = Readonly<{x:number;y:number}>;
type Reading = Readonly<{id:string;x:string;value:number|null;low?:number;size?:number}>;

const turn = Math.PI * 2;
const radarMarks = ['area', 'line', 'column', 'scatter', 'range', 'bubble'] as const;
const radarSeriesKeys = ['id', 'name', 'color', 'data', 'mark'];
const magnitude = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const reading = (layer: PlanRadarLayer): readonly Reading[] => {
  if (layer.mark === 'range') return layer.data.map(({id,x,low,high}) =>
    low === null ? {id,x,value:null} : {id,x,value:high,low});
  if (layer.mark === 'bubble') return layer.data.map(({id,x,y,size}) =>
    size === null ? {id,x,value:null} : {id,x,value:y,size});
  return layer.data.map(({id,x,y}) => ({id,x,value:y}));
};

function layerError(layer: PlanRadarLayer): string | undefined {
  if (!layer || !Array.isArray(layer.data) || Object.keys(layer).some(key => !radarSeriesKeys.includes(key))) return 'BAD_RADAR_SERIES';
  if (layer.mark !== undefined && !radarMarks.includes(layer.mark)) return 'BAD_RADAR_MARK';
  for (const point of layer.data) {
    if (!point || typeof point !== 'object' || Array.isArray(point)) return 'BAD_RADAR_POINT';
    if (layer.mark !== 'range' && layer.mark !== 'bubble') continue;
    const keys = 'low' in point ? ['id','x','low','high'] : ['id','x','y','size'];
    if (Object.keys(point).some(key => !keys.includes(key))) return 'BAD_RADAR_POINT';
    if ('low' in point) {
      if (layer.mark !== 'range' || !(point.low === null && point.high === null) &&
          (!magnitude(point.low) || !magnitude(point.high) || point.low > point.high)) return 'BAD_RADAR_RANGE';
    } else if (layer.mark !== 'bubble' || !(point.y === null || magnitude(point.y)) ||
        !(point.size === null || magnitude(point.size))) return 'BAD_RADAR_BUBBLE';
  }
}

function connectedRadarPath(points: readonly (Projected | null)[], complete: boolean): PlanCommand[] {
  const commands: PlanCommand[] = [];
  if (complete) {
    for (const [i, point] of points.entries()) commands.push({type: i ? 'L' : 'M', ...point!});
    commands.push({type: 'Z'});
  } else {
    for (const [i, point] of points.entries()) {
      const next = points[(i + 1) % points.length];
      if (point && next) commands.push({type: 'M', ...point}, {type: 'L', ...next});
    }
  }
  return commands;
}

function radarMarksFor(
  spec: PlanRadarSpec,
  readings: readonly (readonly Reading[])[],
  frame: RadialFrame,
  maximum: number,
  map: (value: number) => number,
  legend: ReturnType<typeof planLegend>,
): {series: PlanSeries[]; observations: PlanObservation[]} {
  const categories = spec.axes.x.values, step = turn / categories.length, series: PlanSeries[] = [], observations: PlanObservation[] = [];
  const columnSlots = new Map<string, number>();
  for (const definition of spec.series) {
    if (definition.mark === 'column' || definition.mark === 'range') columnSlots.set(definition.id, columnSlots.size);
  }
  const limits = spec.polarBubbleRadii ?? [2,14];
  const maxBubbleSize = Math.max(0,...readings.flatMap(layer => layer.flatMap(point => point.value === null ? [] : [point.size ?? 0])));
  const grouped = spec.series.some(definition => definition.mark !== undefined);
  const groupWidth = step * (1 - (spec.gapRatio ?? .2));
  const columnWidth = groupWidth / Math.max(1, columnSlots.size);

  for (const [index, definition] of spec.series.entries()) {
    const item = legend[index]!;
    if (!item.visible) continue;
    const mark = definition.mark ?? 'area';
    const source = new Map(readings[index]!.map(point => [point.x, point]));
    const columns: PlanRadarColumn[] = [];
    const circles: {pointId:string;cx:number;cy:number;radius:number}[] = [];
    const known = categories.map((category, i) => {
      const point = source.get(category.id);
      if (!point || point.value === null || (point.low ?? point.value) > maximum) return null;
      const {value, low, size} = point, angle = i * step, radius = map(Math.min(value,maximum)), label = category.label ?? category.id;
      const observation = {
        id: {seriesId: definition.id, pointId: point.id}, label, seriesName: definition.name,
        value, color: item.color,
        ...(grouped ? {group:{key: JSON.stringify(['category', category.id]), label, coordinate: i}} : {}),
      };
      if (mark === 'column' || mark === 'range') {
        const start = angle - groupWidth / 2 + columnSlots.get(definition.id)! * columnWidth;
        const end = start + columnWidth;
        const inner = low === undefined ? 0 : map(low);
        const anchor = polar(frame, low === undefined ? radius * .65 : (radius + inner) / 2, start + columnWidth / 2);
        const sector = radius > inner ? sectorPath({...frame, radius,innerRadius:inner}, start, end) : undefined;
        const collapsed = low !== undefined && radius === inner;
        const commands = sector?.status === 'ok' ? sector.value : collapsed && radius > 0 ? [
          {type:'M' as const,...polar(frame,radius,start)},
          {type:'A' as const,radius,largeArc:0 as const,sweep:1 as const,...polar(frame,radius,end)},
        ] : undefined;
        if (commands?.length) columns.push({pointId: point.id, commands, ...(collapsed ? {strokeOnly:true as const} : {})});
        if (collapsed && radius === 0) circles.push({pointId:point.id,cx:anchor.x,cy:anchor.y,radius:2});
        observations.push({...observation, ...anchor, ...(commands?.length ? {
          hit: {type: 'sector', cx: frame.cx, cy: frame.cy, innerRadius: collapsed ? Math.max(0,inner - 3) : inner,
            radius: collapsed ? radius + 3 : radius, start: start - Math.PI / 2, end: end - Math.PI / 2},
        } : collapsed ? {hit:{type:'circle',cx:anchor.x,cy:anchor.y,radius:3}} : {}),
        ...(low === undefined ? {} : {lowValue:low,highValue:value})});
        return null;
      }
      const anchor = polar(frame, radius, angle);
      if (mark === 'bubble' && !size) return null;
      const bubbleRadius = size === undefined ? undefined : Math.max(limits[0],limits[1] * Math.sqrt(size / maxBubbleSize));
      if (mark === 'scatter' || bubbleRadius !== undefined) circles.push({pointId:point.id,cx:anchor.x,cy:anchor.y,radius:bubbleRadius ?? 4});
      observations.push({...observation, ...anchor, ...(size === undefined ? {} : {sizeValue:size}),
        hit: {type:'circle', cx:anchor.x, cy:anchor.y, radius:bubbleRadius ?? 5}});
      return anchor;
    });
    const output = {id:definition.id, name:definition.name, color:item.color, ...(definition.mark ? {polarMark: definition.mark} : {})};
    if (mark === 'column' || mark === 'range') series.push({...output, polarColumns:columns, ...(circles.length ? {circles} : {})});
    else if (mark === 'scatter' || mark === 'bubble') series.push({...output, circles});
    else {
      const complete = known.every(point => point !== null);
      const commands = connectedRadarPath(known, complete);
      series.push({...output, commands, ...(complete && mark === 'area' ? {areaCommands:commands} : {})});
    }
  }
  return {series, observations};
}

/** Radial coordinates are calculated once in Core; hosts consume closed geometry. */
export function planPolar(spec:PlanRadarSpec|PlanPolarSpec,options:PlanOptions):PlanResult{
  const radar=spec.family==='radar',hidden=options.hiddenSeriesIds??[],palette=defaultPalette('light',false).series;
  let categories:readonly Category[],maximum:number,domain:readonly[number,number]|undefined, layers:readonly (readonly Reading[])[] = [];
  if(radar){
    const {polarGrid, gapRatio, polarBubbleRadii, ...input} = spec;
    if (polarGrid !== undefined && polarGrid !== 'polygon' && polarGrid !== 'circle') return invalidPlan('BAD_RADAR_GRID', 'polarGrid');
    if (gapRatio !== undefined && (!Number.isFinite(gapRatio) || gapRatio < 0 || gapRatio > .9)) return invalidPlan('BAD_RADAR_COLUMN_GAP', 'gapRatio');
    if (polarBubbleRadii !== undefined && (!Array.isArray(polarBubbleRadii) || polarBubbleRadii.length !== 2 ||
        polarBubbleRadii.some(value => !magnitude(value) || value < 1 || value > 24) || polarBubbleRadii[0] > polarBubbleRadii[1])) {
      return invalidPlan('BAD_RADAR_BUBBLE_RADII','polarBubbleRadii');
    }
    if(!Array.isArray(spec.series)||spec.series.length>16)return invalidPlan('BAD_RADAR_SERIES','series');
    if (spec.series.reduce((count, s) => count + (Array.isArray(s?.data) ? s.data.length : 0), 0) > 512) return invalidPlan('RADAR_INPUT_LIMIT','series');
    for (const [index, layer] of spec.series.entries()) {
      const error = layerError(layer);
      if (error) return invalidPlan(error,error==='BAD_RADAR_SERIES'?'series':'series[' + index + ']');
    }
    layers=spec.series.map(reading);
    const checked=validateLine({...input,family:'line',series:spec.series.map((layer,index) => {
      const {mark, ...series}=layer;
      return mark==='range'||mark==='bubble' ? {...series,data:layers[index]!.map(({id,x,value})=>({id,x,y:value}))} : series;
    })});if(checked.status==='invalid')return checked;
    if(spec.axes.x.type!=='category'||spec.axes.x.values.length<3||spec.axes.x.values.length>32)return invalidPlan('RADAR_CATEGORY_LIMIT','axes.x');
    if(layers.some(layer=>layer.some(point=>point.value!==null&&point.value<0)))return invalidPlan('NONNEGATIVE_RADIUS_REQUIRED','series.data.y');
    if(hidden.some(id=>!spec.series.some(s=>s.id===id)))return invalidPlan('UNKNOWN_SERIES','options.hiddenSeriesIds');
    categories=spec.axes.x.values;maximum=Math.max(0,...layers.flatMap((layer,index)=>hidden.includes(spec.series[index]!.id)
      ? [] : layer.flatMap(point=>point.value===null?[]:[point.value])));domain=spec.axes.y.domain;
    if(Object.keys(spec.axes.x).some(k=>!['type','values','title'].includes(k))||Object.keys(spec.axes.y).some(k=>!['type','domain','title','nice','ticks'].includes(k)))return invalidPlan('UNKNOWN_RADIAL_AXIS_OPTION','axes');
    if(spec.series.some(s=>new Set(s.data.map((p:PlanRadarSpec['series'][number]['data'][number])=>p.x)).size!==s.data.length))return invalidPlan('DUPLICATE_RADIAL_CATEGORY','series.data.x');
  }else{
    const {domain:_domain,radiusScale:_scale,...pie}=spec,checked=validateRadial({...pie,family:'pie'},'pie');if(checked.status==='invalid')return checked;
    if(spec.data.length<1||spec.data.length>16)return invalidPlan('POLAR_CATEGORY_LIMIT','data');
    if(hidden.some(id=>!spec.data.some(p=>p.id===id)))return invalidPlan('UNKNOWN_SERIES','options.hiddenSeriesIds');
    if(spec.radiusScale!==undefined&&!['linear','area'].includes(spec.radiusScale))return invalidPlan('BAD_RADIUS_SCALE','radiusScale');
    categories=spec.data.map(p=>({id:p.id,label:p.label}));maximum=Math.max(0,...spec.data.filter(p=>!hidden.includes(p.id)).flatMap(p=>p.value===null?[]:[p.value]));domain=spec.domain;
  }
  if(domain&&(domain[0]!==0||!Number.isFinite(domain[1])||domain[1]<=0))return invalidPlan('RADIAL_DOMAIN_STARTS_AT_ZERO','domain');
  const normalized=normalizeNumericDomain(finiteExtent([0,maximum]),{includeZero:true,...(domain?{explicit:domain}:{})});if(normalized.status==='invalid')return normalized;if(normalized.status==='empty')return invalidPlan('EMPTY_DOMAIN','domain');
  const ticks=selectNumericTicks([0,domain?.[1]??(maximum||1)],{nice:radar?(spec.axes.y.nice??!domain):!domain,targetCount:radar?(spec.axes.y.ticks?.targetCount??5):5});if(ticks.status==='invalid')return ticks;
  const {width,height}=options,cx=width/2,cy=height/2,radius=Math.max(8,Math.min(width,height)/2-44),scale=createLinearScale(ticks.value.domain,[0,radius],false);if(scale.status==='invalid')return scale;
  const map=(value:number)=>!radar&&spec.radiusScale==='area'?Math.sqrt(value/ticks.value.domain[1])*radius:scale.value.map(value)!;
  const vertex=(r:number,i:number)=>({x:cx+Math.sin(i/categories.length*Math.PI*2)*r,y:cy-Math.cos(i/categories.length*Math.PI*2)*r});
  const polygon=(r:number):PlanCommand[]=>[...categories.map((_,i):PlanCommand=>({type:i?'L':'M',...vertex(r,i)})),{type:'Z'}];
  const grid:PlanPolarGrid={cx,cy,radius,rings:ticks.value.ticks.filter(v=>v>=0).map(v=>({radius:map(v),label:String(v),...(radar&&spec.polarGrid!=='circle'?{commands:polygon(map(v))}:{})})),spokes:categories.map((c,i)=>({id:c.id,label:c.label??c.id,...vertex(radius,i)}))};
  if (radar) {
    const legend = planLegend(spec.series,palette,hidden);
    const {series, observations} = radarMarksFor(spec, layers, {cx, cy, radius, innerRadius:0}, ticks.value.domain[1], map, legend);
    return freezePlan({status:observations.length?'ok':'empty',frame:{schema:'nc-plan/1',family:spec.family,title:spec.title,description:spec.description??'',unit:spec.axes.y.title??'',width,height,legend,series,observations,grid:[],labels:[],polarGrid:grid}});
  }
  const legend=spec.data.map((p,i)=>({id:p.id,name:p.label,color:p.color??palette[i%palette.length]!,visible:!hidden.includes(p.id)}));
  const series:PlanSeries[]=[],observations:PlanObservation[]=[];
  for(const [i,p]of spec.data.entries()){
    if(hidden.includes(p.id)||p.value===null||p.value>ticks.value.domain[1])continue;
    const color=legend[i]!.color,r=map(p.value),start=(i-.5)/categories.length*Math.PI*2,end=(i+.5)/categories.length*Math.PI*2,a=vertex(r,i-.5),b=vertex(r,i+.5),mid=(start+end)/2;
    // A complete circle needs two arcs; coincident endpoints are a no-op in
    // several native SVG backends, even if a browser tolerates roundoff.
    const commands:PlanCommand[]=r<=0?[]:categories.length===1?[
      {type:'M',x:cx,y:cy-r},{type:'A',radius:r,largeArc:0,sweep:1,x:cx,y:cy+r},
      {type:'A',radius:r,largeArc:0,sweep:1,x:cx,y:cy-r},{type:'Z'},
    ]:[{type:'M',x:cx,y:cy},{type:'L',...a},{type:'A',radius:r,largeArc:end-start>Math.PI?1:0,sweep:1,...b},{type:'Z'}];
    series.push({id:p.id,name:p.label,color,commands,fill:true});observations.push({id:{seriesId:p.id,pointId:p.id},label:p.label,seriesName:spec.title,value:p.value,x:cx+Math.sin(mid)*r*.65,y:cy-Math.cos(mid)*r*.65,color,...(r>0?{hit:{type:'sector' as const,cx,cy,radius:r,innerRadius:0,start,end}}:{})});
  }
  return freezePlan({status:observations.length?'ok':'empty',frame:{schema:'nc-plan/1',family:spec.family,title:spec.title,description:spec.description??'',unit:'',width,height,legend,series,observations,grid:[],labels:[],polarGrid:grid}});
}
