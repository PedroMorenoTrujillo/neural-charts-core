import {array, choice, color, fail, number, record, text, ValidationFailure} from '../internal/data/validation.js';
import {defaultPalette} from '../internal/chart/presentation.js';
import {polar, sectorPath} from '../internal/geometry/radial-sector.js';
import type {PlanFrame, PlanObservation, PlanOptions, PlanResult, PlanSeries} from '../public/plan-types.js';
import type {PlanStellarBubble, PlanStellarFrame, PlanStellarSeries, PlanStellarSpec} from '../public/stellar-plan-types.js';
import type {PlanColorAxisFrame} from '../public/color-axis-types.js';
import {mapValueColors, validateColorAxis} from './color-scale.js';
import {invalidPlan} from './diagnostics.js';
import {freezePlan} from './input.js';
import {planLegend, readPlanTitle} from './plan-presentation.js';

const turn = 2 * Math.PI;
const fields = ['id', 'label'];

function pair(input: unknown, path: string, minimum: number, maximum = Infinity) {
  const values = array(input, 2, path);
  if (values.length !== 2) fail(path);
  const first = number(values[0], path + '[0]', minimum, maximum);
  return [first, number(values[1], path + '[1]', first, maximum)] as const;
}

function checkedSeries(input: unknown, maximum: number): readonly PlanStellarSeries[] {
  const ids = new Set<string>();
  let rings = 0, count = 0;
  return array(input, 16, 'spec.series').map((item, index) => {
    const path = 'spec.series[' + index + ']';
    const raw = record(item, ['type', 'id', 'name', 'color', 'data'], ['type', 'id', 'name', 'data'], path);
    const type = choice(raw.type, ['bubbles', 'ring'], path + '.type');
    if (type === 'ring' && ++rings > 1) fail(path, 'STELLAR_RING_LIMIT');
    const id = text(raw.id, path + '.id', 128), name = text(raw.name, path + '.name');
    if (ids.has(id)) fail(path + '.id', 'DUPLICATE_SERIES_ID');
    ids.add(id);
    const value = {id, name, ...(raw.color === undefined ? {} : {color: color(raw.color, path + '.color')})};
    const data = array(raw.data, type === 'ring' ? 24 : maximum, path + '.data');
    count += data.length;
    if (count > maximum) fail(path + '.data', 'RESOURCE_LIMIT');
    const points = new Set<string>();
    function identity(p: Record<string, unknown>, at: string) {
      const id = text(p.id, at + '.id', 128);
      if (points.has(id)) fail(at + '.id', 'DUPLICATE_POINT_ID');
      points.add(id);
      return {id, label: text(p.label, at + '.label')};
    }
    if (type === 'ring') return {...value, type, data: data.map((item, i) => {
      const at = path + '.data[' + i + ']';
      const p = record(item, [...fields, 'value'], [...fields, 'value'], at);
      return {...identity(p, at), value: number(p.value, at + '.value', 0)};
    })};
    return {...value, type, data: data.map((item, i): PlanStellarBubble => {
      const at = path + '.data[' + i + ']';
      const p = record(item, [...fields, 'angle', 'distance', 'size', 'colorValue'], [...fields, 'angle', 'distance', 'size'], at);
      return {...identity(p, at), angle: number(p.angle, at + '.angle'), distance: number(p.distance, at + '.distance', 0),
        size: number(p.size, at + '.size', 0),
        ...(p.colorValue === undefined ? {} : {colorValue: p.colorValue === null ? null : number(p.colorValue, at + '.colorValue')})};
    })};
  });
}

/** Project a bubble field and a central ring without sharing their domains. */
export function planStellar(input: PlanStellarSpec, options: PlanOptions, capacity: number): PlanResult {
  try {
    const raw = record(input, ['family', 'title', 'description', 'series', 'radialDomain', 'stellarLayout', 'colorAxis'],
      ['family', 'title', 'series'], 'spec');
    for (const key of ['viewport', 'references', 'referenceBands', 'scales', 'stacking', 'stackGroups', 'hierarchy', 'circular', 'gantt', 'wordcloudText'] as const) {
      if (options[key] !== undefined) fail('options.' + key, 'UNSUPPORTED_STELLAR_OPTION');
    }
    const {title, description} = readPlanTitle(raw), {width, height} = options;
    const layout = raw.stellarLayout === undefined ? {} : record(raw.stellarLayout,
      ['centerRatio', 'holeRatio', 'centerLabel', 'centerDetail', 'bubbleRadii', 'ringCount'], [], 'spec.stellarLayout');
    const centerRatio = layout.centerRatio === undefined ? .36 : number(layout.centerRatio, 'spec.stellarLayout.centerRatio', .12, .65);
    const holeRatio = layout.holeRatio === undefined ? .69 : number(layout.holeRatio, 'spec.stellarLayout.holeRatio', 0, .9);
    const label = layout.centerLabel === undefined ? undefined : text(layout.centerLabel, 'spec.stellarLayout.centerLabel', 48, true);
    const detail = layout.centerDetail === undefined ? undefined : text(layout.centerDetail, 'spec.stellarLayout.centerDetail', 48, true);
    const radii = layout.bubbleRadii === undefined ? [3, 10] as const : pair(layout.bubbleRadii, 'spec.stellarLayout.bubbleRadii', 1, 24);
    const ringCount = layout.ringCount === undefined ? 4 : number(layout.ringCount, 'spec.stellarLayout.ringCount', 1, 10);
    if (!Number.isInteger(ringCount)) fail('spec.stellarLayout.ringCount');

    const series = checkedSeries(raw.series, Math.min(capacity, 4096));
    const hidden = options.hiddenSeriesIds ?? [];
    if (hidden.some(id => !series.some(definition => definition.id === id))) fail('options.hiddenSeriesIds', 'UNKNOWN_SERIES');
    const palette = defaultPalette('light', false).series;
    const legend = planLegend(series, palette, hidden);
    const bubblePoints = series.flatMap(layer => layer.type === 'bubbles' ? layer.data : []);
    let maximum = 0, largest = 0;
    for (const point of bubblePoints) {
      maximum = Math.max(maximum, point.distance);
      largest = Math.max(largest, point.size);
    }
    const domain = raw.radialDomain === undefined ? [0, maximum || 1] as const : pair(raw.radialDomain, 'spec.radialDomain', 0);
    if (domain[1] <= domain[0]) fail('spec.radialDomain', 'BAD_RADIAL_DOMAIN');
    const colorAxis = raw.colorAxis === undefined ? undefined : validateColorAxis(raw.colorAxis);
    const colorMapping = colorAxis && mapValueColors(bubblePoints.map(point => point.colorValue ?? null), colorAxis);
    const colors = new Map(bubblePoints.map((point, i) => [point, colorMapping?.values[i]?.color]));
    const colorFrame: PlanColorAxisFrame | undefined = colorAxis?.type === 'continuous' && colorMapping ? {
      ...colorAxis, domain: colorMapping.domain, domainSource: colorAxis.domain ? 'explicit' : colorMapping.domain ? 'source' : 'none',
    } : colorAxis?.type === 'classes' ? colorAxis : undefined;

    const cx = width / 2, cy = height / 2, radius = Math.max(12, Math.min(width, height) / 2 - 16);
    const ring = series.find(layer => layer.type === 'ring');
    const ringRadius = ring || label || detail ? radius * centerRatio : 0;
    const innerRadius = ringRadius * holeRatio;
    const centerFrame = {cx, cy, radius: ringRadius, innerRadius};
    const maxRadius = Math.min(radii[1], (radius - ringRadius) / 5);
    const minRadius = Math.min(radii[0], maxRadius);
    const radialStart = ringRadius + maxRadius + (ringRadius > 0 ? 2 : 0);
    const radialEnd = radius - maxRadius;
    const project = (value: number) => radialStart + (radialEnd - radialStart) * ((value - domain[0]) / (domain[1] - domain[0]));
    const observations: PlanObservation[] = [], paint: PlanSeries[] = [];
    const slices: PlanStellarFrame['center']['slices'][number][] = [];
    for (const [i, layer] of series.entries()) {
      const item = legend[i]!;
      if (!item.visible) continue;
      if (layer.type === 'ring') {
        const maximum = Math.max(0, ...layer.data.map(slice => slice.value));
        if (!maximum) continue;
        const total = layer.data.reduce((sum, slice) => sum + slice.value / maximum, 0);
        const visible = layer.data.filter(slice => slice.value > 0);
        let offset = 0;
        for (const [index, slice] of visible.entries()) {
          const share = (slice.value / maximum) / total;
          const start = offset, finish = index === visible.length - 1 ? turn : Math.min(turn, start + share * turn);
          offset = finish;
          const projected = sectorPath(centerFrame, start, finish);
          if (projected.status !== 'ok' || !projected.value.length) continue;
          const anchor = polar(centerFrame, (ringRadius + innerRadius) / 2, (start + finish) / 2);
          slices.push({pointId: slice.id, commands: projected.value as typeof slices[number]['commands']});
          observations.push({id:{seriesId: layer.id, pointId: slice.id}, label: slice.label, seriesName: layer.name,
            value: slice.value, color: palette[(i + index) % palette.length]!, ...anchor, stellar:{type:'slice', share},
            hit:{type:'sector', cx, cy, radius: ringRadius, innerRadius, start: start - Math.PI / 2, end: finish - Math.PI / 2}});
        }
        paint.push({id: item.id, name: item.name, color: item.color});
        continue;
      }
      const circles: {pointId:string; cx:number; cy:number; radius:number}[] = [];
      for (const point of layer.data) {
        if (point.size === 0 || point.distance < domain[0] || point.distance > domain[1]) continue;
        const size = Math.sqrt(minRadius ** 2 + point.size / largest * (maxRadius ** 2 - minRadius ** 2));
        const at = polar(centerFrame, project(point.distance), ((point.angle % 360 + 360) % 360) * Math.PI / 180);
        circles.push({pointId: point.id, cx: at.x, cy: at.y, radius: size});
        observations.push({id:{seriesId:layer.id, pointId:point.id}, label:point.label, seriesName:layer.name, value:point.distance,
          sizeValue:point.size, color:colors.get(point) ?? item.color, ...at,
          stellar:{type:'bubble', angle:point.angle, ...(point.colorValue === undefined ? {} : {colorValue:point.colorValue})},
          hit:{type:'circle', cx:at.x, cy:at.y, radius:size}});
      }
      paint.push({id:item.id, name:item.name, color:item.color, circles});
    }
    const frame: PlanFrame = {
      schema:'nc-plan/1', family:'stellar', title, description, unit:'', width, height, legend, series:paint, observations,
      annotations:[], grid:[], labels:[],
      polarGrid:{cx, cy, radius, spokes:[], rings:Array.from({length: ringCount + 1}, (_, index) => {
        const value = domain[0] + (domain[1] - domain[0]) * (index / ringCount);
        return {radius: project(value), label:String(Number(value.toPrecision(5)))};
      })},
      stellar:{domain, center:{x:cx, y:cy, holeRadius:innerRadius, slices,
        ...(ring?.id === undefined ? {} : {seriesId:ring.id}), ...(label === undefined ? {} : {label}), ...(detail === undefined ? {} : {detail})}},
      ...(colorFrame ? {colorAxis:colorFrame} : {}),
    };
    return freezePlan({status: observations.length ? 'ok' : 'empty', frame});
  } catch (error) {
    return error instanceof ValidationFailure ? {status:'invalid', diagnostic:error.diagnostic} : invalidPlan('BAD_STELLAR_SPEC', 'spec');
  }
}
