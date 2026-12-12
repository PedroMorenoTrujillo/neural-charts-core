import type {PlanFrame, PlanObservation, PlanSpec} from '../public/plan-types.js';
import type {PlanSpaceFace, PlanSpaceMark, PlanSpaceOptions, PlanSpacePoint, PlanSpaceVector} from '../public/space-types.js';
import {signedSpaceArea, spaceProjector} from './space-camera.js';
import {matrix, surface} from './space-grid.js';
import {areas, columns, dispersion, identity, sectors, stages, vertex, wire, type SpaceModel} from './space-mesh.js';
import {freezePlan} from './input.js';

const columnFamilies = new Set(['column', 'bar', 'columnrange', 'columnpyramid', 'histogram', 'waterfall']);
const areaFamilies = new Set(['area', 'areaspline', 'arearange', 'areasplinerange']);
const sectorFamilies = new Set(['pie', 'donut', 'variablepie']);

export function supportsSpatialMode(family: PlanFrame['family'], mode: NonNullable<PlanSpaceOptions['mode']> = 'volume'): boolean {
  if (mode === 'surface' || mode === 'wireframe') return family === 'contour';
  if (mode === 'matrix') return family === 'heatmap';
  return mode === 'volume' && (columnFamilies.has(family) || areaFamilies.has(family) || sectorFamilies.has(family) ||
    family === 'funnel' || family === 'pyramid' || family === 'scatter' || family === 'bubble');
}

function frameGuides(frame: PlanFrame, depth: number, model: SpaceModel, depthDomain: readonly [number, number] | undefined, options: PlanSpaceOptions) {
  const {width: w, height: h} = frame;
  const floor = [vertex(0, h, 0), vertex(w, h, 0), vertex(w, h, depth), vertex(0, h, depth)];
  const rear = [vertex(0, 0, depth), vertex(w, 0, depth), floor[2]!, floor[3]!];
  if (options.frame !== false) {
    model.faces.unshift(wire([...floor, floor[0]!]), wire([...rear, rear[0]!]), wire([vertex(0, 0, 0), vertex(0, 0, depth)]), wire([vertex(0, 0, 0), floor[0]!]));
    if (!depthDomain) for (const tick of frame.grid) {
      model.faces.unshift(wire([vertex(0, tick.y, 0), vertex(0, tick.y, depth), vertex(w, tick.y, depth)]));
    }
  }
  if (model.labels.length === 0) {
    for (const tick of frame.labels) model.labels.push({axis: 'x', label: tick.label, point: vertex(tick.x, h, 0)});
    for (const tick of frame.yLabels ?? frame.grid) model.labels.push({axis: 'y', label: tick.label, point: vertex(0, tick.y, 0)});
  }
  if (depthDomain && options.zAxis?.visible !== false) {
    const [min, max] = depthDomain, one = min === max;
    for (const t of one ? [.5] : [0, .25, .5, .75, 1]) {
      const proportion = options.zAxis?.reversed ? 1 - t : t;
      const value = min * (1 - proportion) + max * proportion;
      const position = options.mode === 'matrix' || options.mode === 'surface' || options.mode === 'wireframe'
        ? vertex(0, (1 - t) * h * .77 + .10 * h, 0)
        : vertex(w, h, t * depth);
      model.labels.push({axis: 'z', label: String(Number(value.toPrecision(6))), point: position});
    }
  }
}

function envelope(frame: PlanFrame, model: SpaceModel, depth: number) {
  let minX = 0, minY = 0, minZ = 0, maxX = frame.width, maxY = frame.height, maxZ = depth;
  const include = (point: PlanSpaceVector) => {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    minZ = Math.min(minZ, point.z);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
    maxZ = Math.max(maxZ, point.z);
  };
  for (const face of model.faces) for (const point of face.points) include(point);
  return {minimum: vertex(minX, minY, minZ), maximum: vertex(maxX, maxY, maxZ)};
}

/** Project the validated planar geometry without changing source values or identities. */
export function projectSpatialChart(frame: PlanFrame, spec: PlanSpec, options: PlanSpaceOptions): PlanFrame {
  const mode = options.mode ?? 'volume';
  if (!supportsSpatialMode(spec.family, mode)) throw Error('SPATIAL_MODE_UNSUPPORTED_FOR_TYPE');
  const model: SpaceModel = {faces: [], anchors: new Map(), labels: []};
  const depth = Math.min(frame.width, frame.height) * (options.depth ?? .64);
  const circular = sectorFamilies.has(spec.family);
  const stage = spec.family === 'funnel' || spec.family === 'pyramid';
  let domain: readonly [number, number] | undefined;
  if ((mode === 'surface' || mode === 'wireframe') && spec.family === 'contour') {
    domain = surface(frame, spec, options, depth, model);
  } else if (mode === 'matrix' && spec.family === 'heatmap') {
    domain = matrix(frame, options, depth, model);
  } else if (spec.family === 'scatter' || spec.family === 'bubble') {
    domain = dispersion(frame, spec, options, depth, model);
  } else if (circular) {
    sectors(frame, options, depth, model);
  } else if (stage) {
    stages(frame, depth, model);
  } else if (areaFamilies.has(spec.family)) {
    areas(frame, options, depth, model);
  } else {
    columns(frame, options, depth, model);
  }
  if (!circular && !stage) frameGuides(frame, depth, model, domain, options);

  const camera = options.camera ?? {};
  const project = spaceProjector(envelope(frame, model, depth), frame.width, frame.height,
    circular ? {tilt: 52, rotation: 0, ...camera} : stage ? {tilt: 18, rotation: -12, ...camera} : camera);
  const faces: PlanSpaceFace[] = [];
  const visible = new Map<string, {points: readonly PlanSpacePoint[]; depth: number; area: number}>();
  for (const geometry of model.faces) {
    const projected = geometry.points.map(project);
    const area = geometry.kind === 'face' ? signedSpaceArea(projected) : 0;
    if (geometry.kind === 'face') {
      if (Math.abs(area) < .02 || geometry.cull && area > 0) continue;
    }
    const points = projected.map(({x, y}) => ({x, y}));
    const z = projected.reduce((sum, point) => sum + point.depth, 0) / projected.length;
    faces.push({kind: geometry.kind, points, depth: geometry.color ? z : Infinity, color: geometry.color,
      shade: geometry.shade ?? 0, ...(geometry.id ? {id: geometry.id} : {})});
    if (geometry.id && geometry.kind === 'face') {
      const key = identity(geometry.id), nearest = visible.get(key);
      if (!nearest || (stage ? Math.abs(area) > nearest.area : z < nearest.depth)) {
        visible.set(key, {points, depth: z, area: Math.abs(area)});
      }
    }
  }
  const samples = mode === 'surface' || mode === 'wireframe';
  const sources = samples ? [...model.anchors.values()].flatMap(anchor => anchor.observation ? [anchor.observation] : []) : frame.observations;
  const marks: PlanSpaceMark[] = [];
  const observations: PlanObservation[] = [];
  for (const point of sources) {
    const key = identity(point.id), anchor = model.anchors.get(key);
    if ((spec.family === 'scatter' || spec.family === 'bubble') && !anchor) continue;
    const {x, y, depth: distance, scale} = project(anchor?.position ?? vertex(point.x, point.y, 0));
    const radius = anchor?.radius === undefined ? 0 : anchor.radius * scale;
    const {hit: _previousHit, group: _previousGroup, ...source} = point;
    const face = visible.get(key);
    if (radius > 0) marks.push({x, y, radius, depth: distance, color: point.color, id: point.id});
    const center = stage && face ? face.points.reduce((sum, p) => ({
      x: sum.x + p.x / face.points.length, y: sum.y + p.y / face.points.length,
    }), {x: 0, y: 0}) : {x, y};
    observations.push({...source, ...center, ...(anchor?.zValue === undefined ? {} : {zValue: anchor.zValue}),
      ...(radius > 0 ? {hit: {type: 'circle', cx: x, cy: y, radius} as const} :
        face ? {hit: {type: 'polygon', vertices: face.points} as const} : {})});
  }
  const {viewport: _viewport, continuousPlot: _continuousPlot, ...original} = frame;
  return freezePlan({...original, observations, space: {mode, faces, marks, labels: model.labels.map(item => ({
    ...project(item.point), axis: item.axis, label: item.label,
  }))}});
}
