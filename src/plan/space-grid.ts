import type {PlanContourSpec} from '../public/contour-types.js';
import type {PlanFrame, PlanObservation} from '../public/plan-types.js';
import type {PlanSpaceOptions, PlanSpaceVector} from '../public/space-types.js';
import {box, extent, identity, proportion, vertex, wire, type SpaceModel} from './space-mesh.js';

/** Map a normalized height to the same vertical band for geometry and ticks. */
export function gridHeight(height: number, matrix: boolean, ratio: number) {
  return height * (matrix ? .10 + .77 * (1 - ratio) : .14 + .70 * (1 - ratio));
}

const surfacePalette = ['#2456B2', '#137991', '#198C6B', '#C58D28', '#BB4870'] as const;
const limit = (n: number) => Math.min(1, Math.max(0, n));

function surfaceColor(value: number, domain: readonly [number, number]): string {
  const ratio = limit(proportion(value, domain)) * (surfacePalette.length - 1);
  const index = Math.floor(ratio), offset = ratio - index;
  const a = Number.parseInt(surfacePalette[index]!.slice(1), 16);
  const b = Number.parseInt(surfacePalette[Math.min(surfacePalette.length - 1, index + 1)]!.slice(1), 16);
  const rgb = [16, 8, 0].map(shift => Math.round(((a >> shift) & 255) * (1 - offset) + ((b >> shift) & 255) * offset));
  return '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('');
}

interface Sample {
  readonly position: PlanSpaceVector;
  readonly value: number;
  readonly observation: PlanObservation;
}

function crossing(a: Sample, b: Sample, value: number): PlanSpaceVector | undefined {
  if ((a.value < value) === (b.value < value)) return undefined;
  const t = proportion(value, [a.value, b.value]);
  return vertex(a.position.x + (b.position.x - a.position.x) * t,
    a.position.y + (b.position.y - a.position.y) * t - .08,
    a.position.z + (b.position.z - a.position.z) * t);
}

export function surface(frame: PlanFrame, spec: PlanContourSpec, options: PlanSpaceOptions, depth: number, model: SpaceModel) {
  const {grid} = spec, columns = grid.x.length;
  const domain = options.zAxis?.domain ?? extent(grid.values.filter((value): value is number => value !== null));
  const xDomain = spec.axes.x.domain ?? extent(grid.x), yDomain = spec.axes.y.domain ?? extent(grid.y);
  const samples = grid.values.map((value, i): Sample | undefined => {
    if (value === null || value < domain[0] || value > domain[1]) return;
    const x = grid.x[i % columns]!, y = grid.y[Math.floor(i / columns)]!;
    const xRatio = proportion(x, xDomain), yRatio = proportion(y, yDomain);
    if (xRatio < 0 || xRatio > 1 || yRatio < 0 || yRatio > 1) return;
    const heightRatio = proportion(value, domain);
    const position = vertex(frame.width * (spec.axes.x.reversed ? 1 - xRatio : xRatio),
      gridHeight(frame.height, false, options.zAxis?.reversed ? 1 - heightRatio : heightRatio),
      depth * (spec.axes.y.reversed ? 1 - yRatio : yRatio));
    const id = {seriesId: grid.id, pointId: grid.ids[i]!};
    const observation: PlanObservation = {
      id, label: id.pointId, seriesName: spec.title, value, x: position.x, y: position.y,
      xValue: x, yValue: y, zValue: value, color: surfaceColor(value, domain),
    };
    model.anchors.set(identity(id), {position, observation, radius: 2});
    return {position, value, observation};
  });
  const mesh = options.mode === 'wireframe';
  const levels = mesh ? [] : spec.contour.levels;
  const visibleLevels = new Set(frame.legend.filter(item => item.visible).map(item => item.id));
  function triangle(a: Sample, b: Sample, c: Sample) {
    const points = [a.position, b.position, c.position];
    model.faces.push({
      points: mesh ? [...points, points[0]!] : points,
      kind: mesh ? 'wire' : 'face', color: surfaceColor(a.value / 3 + b.value / 3 + c.value / 3, domain),
      shade: 0, id: a.observation.id,
    });
    for (const level of levels) {
      if (visibleLevels.size && !visibleLevels.has(level.id)) continue;
      const points = [crossing(a, b, level.value), crossing(b, c, level.value), crossing(c, a, level.value)]
        .filter((point): point is PlanSpaceVector => point !== undefined);
      if (points.length === 2) model.faces.push(wire(points, level.color ?? '#182945'));
    }
  }
  for (let row = 1; row < grid.y.length; row++) for (let column = 1; column < columns; column++) {
    const i = row * columns + column;
    const a = samples[i - 1 - columns], b = samples[i - columns], c = samples[i], d = samples[i - 1];
    if (a && b && c && d) {
      triangle(a, b, c);
      triangle(a, c, d);
    }
  }
  for (const label of frame.labels) model.labels.push({
    axis: 'x', label: label.label, point: vertex(frame.width * (label.value === undefined ? label.x / frame.width :
      spec.axes.x.reversed ? 1 - proportion(label.value, xDomain) : proportion(label.value, xDomain)), frame.height, 0),
  });
  for (const label of frame.grid) model.labels.push({
    axis: 'y', label: label.label, point: vertex(frame.width, frame.height,
      depth * (label.value === undefined ? label.y / frame.height : spec.axes.y.reversed ? 1 - proportion(label.value, yDomain) : proportion(label.value, yDomain))),
  });
  return domain;
}

export function matrix(frame: PlanFrame, options: PlanSpaceOptions, depth: number, model: SpaceModel) {
  const {heatmapLayout: layout, heatmapData: cells} = frame;
  if (!layout || !cells) return;
  const domain = options.zAxis?.domain ?? extent([0, ...cells.flatMap(cell => cell.value === null ? [] : [cell.value])]);
  const dz = depth / Math.max(1, layout.rowCount);
  const projectValue = (value: number) => {
    const ratio = limit(proportion(value, domain));
    return gridHeight(frame.height, true, options.zAxis?.reversed ? 1 - ratio : ratio);
  };
  const zero = projectValue(0);
  for (const cell of cells) {
    if (cell.value === null || !cell.painted || cell.color.type === 'missing') continue;
    const column = layout.columns[cell.column], row = layout.rows[cell.row];
    if (!column || !row) continue;
    const x = column.from + (column.to - column.from) * .1;
    const width = (column.to - column.from) * .8;
    const z = depth * (row.from + row.to) / (2 * frame.height);
    const y = projectValue(cell.value), id = {seriesId: 'cells', pointId: cell.id};
    box(model.faces, x, Math.min(y, zero), z - dz * .34, width, Math.abs(zero - y), dz * .68, {
      id, color: cell.color.color,
    });
    model.anchors.set(identity(id), {position: vertex(x + width / 2, y, z)});
  }
  for (const label of frame.labels) model.labels.push({axis: 'x', label: label.label, point: vertex(label.x, frame.height, 0)});
  for (const label of frame.yLabels ?? []) model.labels.push({axis: 'y', label: label.label,
    point: vertex(frame.width, frame.height, depth * label.y / frame.height)});
  return domain;
}
