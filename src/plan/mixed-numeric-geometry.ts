import type {PlanBar,PlanCommand,PlanMixedIntervalColumnPoint,PlanObservation,PlanScatterSpec,PlanSeries} from '../public/plan-types.js';
import type {ScatterFrameContext} from './additional.js';
import {clipGraphSegment} from './graph-geometry.js';
import {hitRectangle} from './xrange.js';

export function projectMixedIntervals(points: readonly PlanMixedIntervalColumnPoint[], layer: PlanSeries,
                                      {xDomain,yDomain,mapX,mapY,plot}: ScatterFrameContext) {
  const bars:PlanBar[]=[],observations:PlanObservation[]=[];
  const base=Math.min(yDomain[1],Math.max(yDomain[0],0));
  for (const point of points) {
    if (point.y===null||point.end<=xDomain[0]||point.start>=xDomain[1]) continue;
    const value=Math.min(yDomain[1],Math.max(yDomain[0],point.y));
    if (value===base&&point.y!==0) continue;
    const x0=mapX(Math.max(xDomain[0],point.start))!,x1=mapX(Math.min(xDomain[1],point.end))!;
    const y0=mapY(base)!,y1=mapY(value)!;
    const x=Math.min(x0,x1),y=Math.min(y0,y1),width=Math.abs(x1-x0),height=Math.abs(y1-y0);
    if(!width)continue;
    const bar={pointId:point.id,x,y,width,height};
    bars.push(bar);
    observations.push({
      id:{seriesId:layer.id,pointId:point.id},seriesName:layer.name,label:point.id,color:layer.color,
      value:point.y,x:x+width/2,y:y1,intervalColumn:{start:point.start,end:point.end},
      hit:hitRectangle(x,y,x+width,y+Math.max(height,1),plot),
    });
  }
  return {bars,observations};
}

export function projectMixedNumericLine(points:PlanScatterSpec['series'][number]['data'],context:ScatterFrameContext):PlanCommand[] {
  const {xDomain,yDomain,mapX,mapY}=context;
  const source={x:xDomain[0],y:yDomain[0],width:xDomain[1]-xDomain[0],height:yDomain[1]-yDomain[0]};
  const commands:PlanCommand[]=[];
  let previous:Readonly<{x:number;y:number}>|undefined, tail:Readonly<{x:number;y:number}>|undefined;
  for (const {x,y} of points) {
    if(x===null||y===null){previous=tail=undefined;continue;}
    const current={x,y};
    const segment=previous&&clipGraphSegment(previous,current,source);
    previous=current;
    if(!segment){tail=undefined;continue;}
    const [start,end]=segment;
    if(!tail||start.x!==tail.x||start.y!==tail.y)commands.push({type:'M',x:mapX(start.x)!,y:mapY(start.y)!});
    commands.push({type:'L',x:mapX(end.x)!,y:mapY(end.y)!});
    tail=end;
  }
  return commands;
}
