import type {PlanFrame} from '../public/plan-types.js';
import type {PlanSpaceAxis, PlanSpaceOptions, PlanSpaceVector} from '../public/space-types.js';
import type {ProjectedPoint} from './space-camera.js';
import {gridHeight} from './space-grid.js';
import {vertex, wire, type SpaceModel} from './space-mesh.js';

type Coordinate = 'x' | 'y' | 'z';
type Project = (point: PlanSpaceVector) => ProjectedPoint;

// Choose a silhouette edge by comparing its outward normal with the preferred
// reading direction. The same edge owns every tick, including after a half turn.
function exteriorEdge(corners: PlanSpaceVector[], along: Coordinate, project: Project) {
  const offset = {x: 4, y: 2, z: 1}[along];
  const projected = corners.map(project);
  let best: {origin: PlanSpaceVector; start: ProjectedPoint; end: ProjectedPoint;
    normal: {x: number; y: number}; score: number} | undefined;
  for (const [index, origin] of corners.entries()) {
    if (index & offset) continue;
    const start = projected[index]!, end = projected[index + offset]!;
    const dx = end.x - start.x, dy = end.y - start.y, length = Math.hypot(dx, dy);
    if (length < 1) continue;
    for (const sign of [-1, 1]) {
      const x = -sign * dy / length, y = sign * dx / length;
      const overlap = Math.max(...projected.map(p => (p.x - start.x) * x + (p.y - start.y) * y));
      const preference = along === 'x' ? y : along === 'y' ? -x : x + .2 * y;
      const score = preference - overlap + Math.min(length, 300) / 3000;
      if (!best || score > best.score) best = {origin, start, end, normal: {x, y}, score};
    }
  }
  return best;
}

export function spatialAxes(frame: PlanFrame, depth: number, model: SpaceModel, domain: readonly [number, number] | undefined,
    options: PlanSpaceOptions, project: Project): PlanSpaceAxis[] {
  const {width: w, height: h} = frame;
  const grid = options.mode === 'matrix' || options.mode === 'surface' || options.mode === 'wireframe';
  const horizontal = frame.family === 'bar' || frame.cartesianOrientation === 'horizontal' || frame.columnRangeOrientation === 'horizontal';
  const roles: Record<Coordinate, Coordinate> = grid ? {x:'x', y:'z', z:'y'} :
    horizontal ? {x:'y', y:'x', z:'z'} : {x:'x', y:'y', z:'z'};
  if (!grid) {
    for (const tick of frame.labels) model.labels.push({axis: roles.x, label: tick.label, point: vertex(tick.x, h, 0)});
    for (const tick of frame.yLabels ?? frame.grid) model.labels.push({axis: roles.y, label: tick.label, point: vertex(0, tick.y, 0)});
  }
  if (domain && options.zAxis?.visible !== false) {
    const [min, max] = domain;
    for (const t of min === max ? [.5] : [0, .25, .5, .75, 1]) {
      const fraction = options.zAxis?.reversed ? 1 - t : t;
      const value = min * (1 - fraction) + max * fraction;
      const point = grid ? vertex(0, gridHeight(h, options.mode === 'matrix', t), 0) : vertex(w, h, t * depth);
      model.labels.push({axis:'z', label:String(value), point});
    }
  }
  const corners: PlanSpaceVector[] = [];
  for (const x of [0,w]) for (const y of [0,h]) for (const z of [0,depth]) corners.push(vertex(x,y,z));
  const axes: PlanSpaceAxis[] = [];
  const farX = project(corners[4]!).depth > project(corners[0]!).depth ? w : 0;
  const farZ = project(corners[1]!).depth > project(corners[0]!).depth ? depth : 0;
  const floor = project(corners[2]!).depth >= project(corners[0]!).depth ? h : 0;
  if (options.frame !== false) {
    const outline = (a: PlanSpaceVector, b: PlanSpaceVector, c: PlanSpaceVector, d: PlanSpaceVector) =>
      model.faces.push(wire([a,b,c,d,a]));
    outline(vertex(0,floor,0), vertex(w,floor,0), vertex(w,floor,depth), vertex(0,floor,depth));
    outline(vertex(0,0,farZ), vertex(w,0,farZ), vertex(w,h,farZ), vertex(0,h,farZ));
    model.faces.push(wire([vertex(farX,h-floor,farZ), vertex(farX,h-floor,depth-farZ), vertex(farX,floor,depth-farZ)]));
  }
  for (const along of ['x','y','z'] as const) {
    const axis = roles[along];
    const edge = exteriorEdge(corners, along, project);
    if (!edge || !model.labels.some(label => label.axis === axis)) continue;
    const {start,end,normal,origin} = edge;
    axes.push({axis,start,end,normal});
    for (const [i,label] of model.labels.entries()) {
      if (label.axis !== axis) continue;
      const v = label.point[along];
      model.labels[i] = {...label, point:{...origin, [along]:v}};
      if (options.frame === false) continue;
      const guide = along === 'x' ? [vertex(v,floor,depth-farZ),vertex(v,floor,farZ),vertex(v,h-floor,farZ)] :
        along === 'y' ? [vertex(w-farX,v,farZ),vertex(farX,v,farZ),vertex(farX,v,depth-farZ)] :
        [vertex(w-farX,floor,v),vertex(farX,floor,v),vertex(farX,h-floor,v)];
      model.faces.push(wire(guide));
    }
  }
  return axes;
}
