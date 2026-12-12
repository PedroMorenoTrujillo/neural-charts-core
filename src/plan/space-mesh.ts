import type {PlanCommand, PlanFrame, PlanObservation, PlanSpec} from '../public/plan-types.js';
import type {PlanSpaceId, PlanSpaceOptions, PlanSpaceVector} from '../public/space-types.js';
import {meanSpacePoint, outwardFace} from './space-camera.js';

type SpaceColor = Readonly<{color: string; id?: PlanSpaceId; shade?: number}>;
export type WorldFace = SpaceColor & Readonly<{points: readonly PlanSpaceVector[]; kind: 'face' | 'wire'; cull?: boolean}>;
export interface WorldAnchor {
  readonly position: PlanSpaceVector;
  readonly radius?: number;
  readonly zValue?: number;
  readonly observation?: PlanObservation;
}
export interface WorldLabel {
  readonly point: PlanSpaceVector;
  readonly axis: 'x' | 'y' | 'z';
  readonly label: string;
}
export interface SpaceModel {
  readonly faces: WorldFace[];
  readonly anchors: Map<string, WorldAnchor>;
  readonly labels: WorldLabel[];
}

export const vertex = (x: number, y: number, z: number): PlanSpaceVector => ({x, y, z});
export const identity = ({seriesId, pointId}: PlanSpaceId): string => JSON.stringify([seriesId, pointId]);
export const wire = (points: readonly PlanSpaceVector[], color = '', id?: PlanSpaceId): WorldFace =>
  ({points, color, kind: 'wire', ...(id ? {id} : {})});

export function solid(faces: WorldFace[], top: readonly PlanSpaceVector[], bottom: readonly PlanSpaceVector[], style: SpaceColor, capTop = true, capBottom = true) {
  const center = meanSpacePoint([...top, ...bottom]);
  const add = (points: readonly PlanSpaceVector[], shade: number) => faces.push({
    ...style, points: outwardFace(points, center), shade, kind: 'face', cull: true,
  });
  if (capTop) add(top, .13);
  if (capBottom) add(bottom, -.22);
  for (let index = 0; index < top.length; index++) {
    const next = (index + 1) % top.length;
    const shade = top.length <= 4 ? [0, -.18, -.25, -.07][index]! : -.08 + .15 * Math.cos(index * Math.PI * 2 / top.length);
    // A collapsed end is a single vertex. Repeating it would give a zero normal.
    const a = top[index]!, b = top[next]!, c = bottom[next]!, d = bottom[index]!;
    add(a === b ? [a, c, d] : c === d ? [a, b, c] : [a, b, c, d], shade);
  }
}

export function box(faces: WorldFace[], x: number, y: number, z: number, width: number, height: number, depth: number, style: SpaceColor) {
  const face = (plane: number) => [vertex(x, y, plane), vertex(x + width, y, plane),
    vertex(x + width, y + height, plane), vertex(x, y + height, plane)];
  solid(faces, face(z), face(z + depth), style);
}

function ring(x: number, y: number, z: number, rx: number, rz: number, sides: number, horizontal: boolean) {
  return Array.from({length: sides}, (_, index) => {
    const angle = 2 * Math.PI * index / sides;
    const other = Math.sin(angle) * rz;
    return horizontal ? vertex(x, y + Math.cos(angle) * rx, z + other) : vertex(x + Math.cos(angle) * rx, y, z + other);
  });
}

export function columns(frame: PlanFrame, options: PlanSpaceOptions, depth: number, model: SpaceModel) {
  const horizontal = frame.cartesianOrientation === 'horizontal' || frame.family === 'bar' || frame.columnRangeOrientation === 'horizontal';
  const lanes = options.arrangement === 'depth';
  const count = lanes ? Math.max(1, frame.series.length) : 1;
  const laneWidth = depth / count;
  const thickness = laneWidth * (options.thickness ?? .57);
  const centers = new Map<string, number>();
  if (lanes) {
    for (const point of frame.observations) {
      if (point.group) centers.set(identity(point.id), point.group.coordinate);
    }
  }
  for (const [index, series] of frame.series.entries()) {
    const z = lanes ? laneWidth * index : 0;
    for (const bar of series.bars ?? []) {
      if (bar.pointId === undefined || bar.width <= 0 || bar.height <= 0) continue;
      const id = {seriesId: series.id, pointId: bar.pointId};
      const style = {id, color: series.color};
      const center = centers.get(identity(id));
      const x = !horizontal && center !== undefined ? center : bar.x + bar.width / 2;
      const y = horizontal && center !== undefined ? center : bar.y + bar.height / 2;
      if (options.columnShape === 'cylinder') {
        const radius = (horizontal ? bar.height : bar.width) / 2;
        const spread = Math.min(radius, thickness / 2);
        const center = z + spread;
        const rings = horizontal
          ? [ring(bar.x, y, center, radius, spread, 14, true), ring(bar.x + bar.width, y, center, radius, spread, 14, true)]
          : [ring(x, bar.y, center, radius, spread, 14, false), ring(x, bar.y + bar.height, center, radius, spread, 14, false)];
        solid(model.faces, rings[0]!, rings[1]!, style);
      } else {
        box(model.faces, x - bar.width / 2, y - bar.height / 2, z, bar.width, bar.height, thickness, style);
      }
      model.anchors.set(identity(id), {position: vertex(x, y, z + thickness / 2)});
    }
  }
}

function paths(commands: readonly PlanCommand[], z: number): readonly (readonly PlanSpaceVector[])[] {
  const groups: PlanSpaceVector[][] = [];
  let group: PlanSpaceVector[] = [];
  for (const command of commands) {
    if (command.type === 'Z' || command.type === 'M') {
      if (group.length > 1) groups.push(group);
      group = [];
      if (command.type === 'Z') continue;
    }
    if (command.type === 'Q') {
      const previous = group.at(-1);
      if (!previous) continue;
      for (let i = 1; i < 9; i++) {
        const t = i / 8, a = 1 - t;
        group.push(vertex(a * a * previous.x + 2 * a * t * command.cx + t * t * command.x,
          a * a * previous.y + 2 * a * t * command.cy + t * t * command.y, z));
      }
    } else group.push(vertex(command.x, command.y, z));
  }
  if (group.length > 1) groups.push(group);
  return groups;
}

export function areas(frame: PlanFrame, options: PlanSpaceOptions, depth: number, model: SpaceModel) {
  const planes = options.arrangement !== 'side-by-side';
  const interval = depth / Math.max(1, frame.series.length);
  const planeById = new Map<string, number>();
  for (const [i, series] of frame.series.entries()) {
    const z = planes ? i * interval : 0;
    planeById.set(series.id, z);
    for (const points of paths(series.areaCommands ?? (series.fill ? series.commands ?? [] : []), z)) {
      model.faces.push({points, color: series.color, kind: 'face', shade: 0});
    }
    for (const points of paths(series.commands ?? [], z - .02)) model.faces.push(wire(points, series.color));
  }
  for (const point of frame.observations) model.anchors.set(identity(point.id), {
    position: vertex(point.x, point.y, planeById.get(point.id.seriesId) ?? 0), radius: 3,
  });
}

export function sectors(frame: PlanFrame, options: PlanSpaceOptions, depth: number, model: SpaceModel) {
  const thickness = depth * (options.thickness ?? .28);
  const top = frame.height / 2 - thickness / 2;
  const cx = frame.width / 2, cz = depth / 2;
  for (const observation of frame.observations) {
    const hit = observation.hit;
    if (hit?.type !== 'sector' || hit.end <= hit.start || hit.radius <= 0) continue;
    const span = Math.min(Math.PI * 2, hit.end - hit.start);
    const pieces = Math.max(1, Math.ceil(span / (Math.PI / 18)));
    const radius = Math.min(hit.radius, Math.min(frame.width, frame.height) * .46);
    const inner = radius * hit.innerRadius / hit.radius;
    const style = {id: observation.id, color: observation.color};
    const polar = (angle: number, r: number, y: number) => vertex(cx + Math.cos(angle) * r, y, cz + Math.sin(angle) * r);
    for (let i = 0; i < pieces; i++) {
      const start = hit.start + i * span / pieces;
      const end = hit.start + (i + 1) * span / pieces;
      const section = (y: number) => [polar(start, inner, y), polar(start, radius, y), polar(end, radius, y), polar(end, inner, y)];
      const upper = section(top), lower = section(top + thickness);
      const center = meanSpacePoint([...upper, ...lower]);
      const add = (points: readonly PlanSpaceVector[], shade: number) => model.faces.push({
        ...style, points: outwardFace(points, center), shade, kind: 'face', cull: true,
      });
      add(upper, .05);
      add(lower, -.23);
      add([upper[1]!, upper[2]!, lower[2]!, lower[1]!], -.12 + .12 * Math.cos(start));
      if (inner > 0) add([upper[3]!, upper[0]!, lower[0]!, lower[3]!], -.2);
      if (span < Math.PI * 2 - .0001 && i === 0) add([upper[0]!, upper[1]!, lower[1]!, lower[0]!], -.2);
      if (span < Math.PI * 2 - .0001 && i === pieces - 1) add([upper[2]!, upper[3]!, lower[3]!, lower[2]!], -.15);
    }
    model.anchors.set(identity(observation.id), {
      position: polar(hit.start + span / 2, (inner + radius) / 2, top),
    });
  }
}

export function stages(frame: PlanFrame, depth: number, model: SpaceModel) {
  const cx = frame.width / 2, z = depth / 2;
  const pyramid = frame.family === 'pyramid';
  const layers = [];
  let maxRadius = 0, top = Infinity, bottom = -Infinity;
  for (const item of frame.observations) {
    if (item.hit?.type !== 'polygon') continue;
    const widths = new Map<number, number>();
    for (const {x, y} of item.hit.vertices) {
      const radius = Math.abs(x - cx);
      widths.set(y, Math.max(widths.get(y) ?? 0, radius));
      maxRadius = Math.max(maxRadius, radius);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    layers.push({item, profile: [...widths].sort(([a], [b]) => a - b)});
  }
  if (!maxRadius) return;

  // Scale both dimensions by the same fraction so every section converges
  // on the apex, including when the container is much wider than it is tall.
  const halfWidth = Math.min(maxRadius * .84, (bottom - top) * .68);
  function section(y: number, radius: number) {
    const fraction = radius / maxRadius;
    const rx = halfWidth * fraction, rz = z * fraction;
    if (!pyramid) return ring(cx, y, z, rx, rz, 18, false);
    if (!radius) {
      const tip = vertex(cx, y, z);
      return [tip, tip, tip, tip];
    }
    return [vertex(cx - rx, y, z - rz), vertex(cx + rx, y, z - rz),
      vertex(cx + rx, y, z + rz), vertex(cx - rx, y, z + rz)];
  }

  for (const {item, profile} of layers) {
    const rings = profile.map(([y, radius]) => section(y, radius));
    for (let i = 1; i < rings.length; i++) {
      // Only the two external planes are visible. Internal caps can otherwise
      // paint over the layer above or below when faces are sorted by depth.
      solid(model.faces, rings[i - 1]!, rings[i]!, {id: item.id, color: item.color},
        profile[i - 1]![0] === top && profile[i - 1]![1] > 0,
        profile[i]![0] === bottom && profile[i]![1] > 0);
    }
    model.anchors.set(identity(item.id), {position: vertex(cx, item.y, z)});
  }
}

export function extent(values: Iterable<number>, fallback: readonly [number, number] = [0, 1]): readonly [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const value of values) if (Number.isFinite(value)) {
    lo = Math.min(lo, value);
    hi = Math.max(hi, value);
  }
  return lo > hi ? fallback : [lo, hi];
}

export function proportion(value: number, [lo, hi]: readonly [number, number]): number {
  if (lo === hi) return .5;
  const extent = hi - lo;
  return Number.isFinite(extent) ? (value - lo) / extent : (value / 2 - lo / 2) / (hi / 2 - lo / 2);
}

export function dispersion(frame: PlanFrame, spec: Extract<PlanSpec, {family: 'scatter' | 'bubble'}>, options: PlanSpaceOptions, depth: number, model: SpaceModel) {
  const rendered = new Map(frame.observations.map(point => [identity(point.id), point]));
  const z = new Map<string, number | null | undefined>();
  for (const series of spec.series) for (const point of series.data) {
    const value = spec.family === 'scatter' ? point.z : 'spatialZ' in point ? point.spatialZ : undefined;
    z.set(identity({seriesId: series.id, pointId: point.id}), value);
  }
  const domain = options.zAxis?.domain ?? extent([...z.values()].filter((value): value is number => typeof value === 'number'));
  const useDepth = options.zAxis !== undefined || [...z.values()].some(value => value !== undefined);
  for (const [i, series] of spec.series.entries()) {
    let previous: PlanSpaceVector | undefined;
    for (const source of series.data) {
      const key = identity({seriesId: series.id, pointId: source.id}), item = rendered.get(key), value = z.get(key);
      if (!item || useDepth && (value == null || value < domain[0] || value > domain[1])) {
        previous = undefined;
        continue;
      }
      const ratio = value === undefined ? (i + .5) / spec.series.length : proportion(value!, domain);
      const position = vertex(item.x, item.y, depth * (options.zAxis?.reversed ? 1 - ratio : ratio));
      const radius = item.hit?.type === 'circle' ? item.hit.radius : 4;
      model.anchors.set(key, {position, radius, ...(typeof value === 'number' ? {zValue: value} : {})});
      if (spec.family === 'scatter' && spec.connectPoints && previous) model.faces.push(wire([previous, position], item.color, item.id));
      previous = position;
    }
  }
  return useDepth ? domain : undefined;
}
