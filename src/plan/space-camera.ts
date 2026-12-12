import type {PlanSpaceCamera, PlanSpacePoint, PlanSpaceVector} from '../public/space-types.js';

export type ProjectedPoint = PlanSpacePoint & Readonly<{depth: number; scale: number}>;
export type SpaceBounds = Readonly<{minimum: PlanSpaceVector; maximum: PlanSpaceVector}>;

const radians = Math.PI / 180;
const limit = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

export function spaceProjector(bounds: SpaceBounds, width: number, height: number, camera: PlanSpaceCamera = {}) {
  const {minimum, maximum} = bounds;
  const cx = (minimum.x + maximum.x) / 2;
  const cy = (minimum.y + maximum.y) / 2;
  const cz = (minimum.z + maximum.z) / 2;
  const tilt = limit(camera.tilt ?? 27, -85, 85) * radians;
  const rotation = (camera.rotation ?? -28) % 360 * radians;
  const sa = Math.sin(tilt), ca = Math.cos(tilt), sb = Math.sin(rotation), cb = Math.cos(rotation);
  const diameter = Math.hypot(maximum.x - minimum.x, maximum.y - minimum.y, maximum.z - minimum.z);
  const distance = Math.max(1, diameter) * limit(camera.distance ?? 2.8, 1, 12);
  const perspective = camera.projection !== 'orthographic';

  function rotate({x, y, z}: PlanSpaceVector): ProjectedPoint {
    const horizontal = cb * (x - cx) + sb * (z - cz);
    const away = cb * (z - cz) - sb * (x - cx);
    const depth = sa * (y - cy) + ca * away;
    const scale = perspective ? distance / (distance + depth) : 1;
    return {x: horizontal * scale, y: (ca * (y - cy) - sa * away) * scale, depth, scale};
  }

  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const x of [minimum.x, maximum.x]) for (const y of [minimum.y, maximum.y]) for (const z of [minimum.z, maximum.z]) {
    const corner = rotate({x, y, z});
    left = Math.min(left, corner.x);
    right = Math.max(right, corner.x);
    top = Math.min(top, corner.y);
    bottom = Math.max(bottom, corner.y);
  }
  const inset = Math.min(42, width * .09, height * .11);
  const fit = limit(camera.zoom ?? 1, .6, 3) * Math.min(
    (width - 2 * inset) / Math.max(1, right - left),
    (height - 2 * inset) / Math.max(1, bottom - top),
  );
  const dx = (width - fit * (right + left)) / 2;
  const dy = (height - fit * (bottom + top)) / 2;
  return (point: PlanSpaceVector): ProjectedPoint => {
    const {x, y, depth, scale} = rotate(point);
    return {x: dx + x * fit, y: dy + y * fit, depth, scale: scale * fit};
  };
}

export function signedSpaceArea(points: readonly PlanSpacePoint[]): number {
  let area = 0;
  for (const [index, a] of points.entries()) {
    const b = points[(index + 1) % points.length]!;
    area += a.x * b.y - a.y * b.x;
  }
  return area / 2;
}

export function meanSpacePoint(points: readonly PlanSpaceVector[]): PlanSpaceVector {
  let x = 0, y = 0, z = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
    z += point.z;
  }
  return {x: x / points.length, y: y / points.length, z: z / points.length};
}

export function outwardFace(points: readonly PlanSpaceVector[], center: PlanSpaceVector): readonly PlanSpaceVector[] {
  const [a, b, c] = points;
  if (!a || !b || !c) return points;
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  const facing = (uy * vz - uz * vy) * (a.x - center.x) +
    (uz * vx - ux * vz) * (a.y - center.y) + (ux * vy - uy * vx) * (a.z - center.z);
  return facing < 0 ? [...points].reverse() : points;
}
