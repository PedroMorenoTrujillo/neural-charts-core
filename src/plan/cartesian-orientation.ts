import type {PlanCommand, PlanFrame, PlanHitRegion} from '../public/plan-types.js';
import {freezePlan} from './input.js';

export function isSimpleTransposableCartesian(family: unknown): family is 'line' | 'spline' | 'area' | 'areaspline' {
  return family === 'line' || family === 'spline' || family === 'area' || family === 'areaspline';
}
export function isTransposableCartesian(family: unknown): boolean {
  return isSimpleTransposableCartesian(family) || family === 'mixed' || family === 'arearange' || family === 'areasplinerange';
}

/** Reorient an already projected Cartesian frame while keeping source axes and values. */
export function transposeCartesianFrame(frame: PlanFrame): PlanFrame {
  const {height, width, viewport, continuousPlot, annotations, references, referenceBands} = frame;
  const point = ({x,y}: {x:number;y:number}) => ({x:height-y,y:x});
  const box = ({x,y,width,height}: {x:number;y:number;width:number;height:number}) =>
    ({x:frame.height-y-height,y:x,width:height,height:width});
  const bar = <T extends {x:number;y:number;width:number;height:number}>(value:T):T => ({...value,...box(value)});
  const circle = <T extends {cx:number;cy:number}>(value:T):T => ({...value,cx:height-value.cy,cy:value.cx});
  const axis = <T extends {y:number}>(tick:T):T => ({...tick,y:height-tick.y});
  const command = (entry: PlanCommand): PlanCommand => {
    if (entry.type === 'Z') return entry;
    if (entry.type === 'Q') return {...entry,...point(entry),cx:height-entry.cy,cy:entry.cx};
    if (entry.type === 'A') return {...entry,...point(entry),radius:entry.radiusY??entry.radius,
      ...(entry.radiusY === undefined ? {} : {radiusY:entry.radius})};
    return {...entry,...point(entry)};
  };
  const hit = (region: PlanHitRegion): PlanHitRegion => {
    if (region.type === 'polygon') return {...region,vertices:region.vertices.map(point)};
    if (region.type === 'compoundPolygon') return {...region,polygons:region.polygons.map(vertices=>vertices.map(point))};
    const center = {cx:height-region.cy,cy:region.cx};
    return region.type === 'circle' ? {...region,...center}
      : {...region,...center,start:region.start+Math.PI/2,end:region.end+Math.PI/2};
  };
  return freezePlan({
    ...frame,width:height,height:width,cartesianOrientation:'horizontal',
    labels:frame.grid.map(({y,...tick})=>({...tick,x:height-y})),
    yLabels:frame.labels.map(({x,...tick},index)=>({...tick,id:String(index),y:x})),grid:[],
    ...(frame.secondaryGrid ? {secondaryGrid:frame.secondaryGrid.map(axis)} : {}),
    ...(frame.additionalYAxes ? {additionalYAxes:frame.additionalYAxes.map(scale=>({...scale,grid:scale.grid.map(axis)}))} : {}),
    series:frame.series.map(series=>({...series,
      ...(series.commands ? {commands:series.commands.map(command)} : {}),
      ...(series.areaCommands ? {areaCommands:series.areaCommands.map(command)} : {}),
      ...(series.nodeCommands ? {nodeCommands:series.nodeCommands.map(command)} : {}),
      ...(series.bars ? {bars:series.bars.map(bar)} : {}),
      ...(series.circles ? {circles:series.circles.map(circle)} : {}),
      ...(series.parts ? {parts:series.parts.map(part=>({...part,
        ...(part.commands ? {commands:part.commands.map(command)} : {}),
        ...(part.bars ? {bars:part.bars.map(bar)} : {}),
      }))} : {}),
    })),
    observations:frame.observations.map(observation=>({...observation,...point(observation),
      ...(observation.hit ? {hit:hit(observation.hit)} : {}),
      ...(observation.errorbar ? {errorbar:{commands:observation.errorbar.commands.map(command)}} : {}),
    })),
    ...(viewport?.plot ? {viewport:{...viewport,plot:box(viewport.plot)}} : {}),
    ...(continuousPlot ? {continuousPlot:{...continuousPlot,
      y:{...continuousPlot.y,range:[height-continuousPlot.y.range[0],height-continuousPlot.y.range[1]] as const},
    }} : {}),
    ...(annotations ? {annotations:annotations.map(annotation=>({...annotation,...point(annotation),
      ...(annotation.box ? {box:{...annotation.box,width:annotation.box.height,height:annotation.box.width}} : {}),
    }))} : {}),
    ...(references ? {references:references.map(reference=>reference.status!=='visible' ? reference : {
      ...reference,line:{x1:height-reference.line.y1,y1:reference.line.x1,x2:height-reference.line.y2,y2:reference.line.x2},
    })} : {}),
    ...(referenceBands ? {referenceBands:referenceBands.map(band=>band.status!=='visible' ? band : {...band,box:box(band.box)})} : {}),
  });
}
