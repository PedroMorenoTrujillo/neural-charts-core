import {describe, expect, it} from 'vitest';
import {planChart, type PlanTreemapSpec} from '../../src/plan.js';

const source = {
  family: 'treemap', title: 'Market',
  root: {id: 'market', children: [{id: 'sector', children: [
    {id: 'first', value: 20, colorValue: -2},
    {id: 'second', value: 20, colorValue: 4},
    {id: 'missing', value: 10, colorValue: null},
  ]}]},
  colorAxis: {
    type: 'continuous', domain: [-2, 8], midpoint: 0, missingColor: '#dddddd',
    stops: [{at: 0, color: '#b00020'}, {at: .5, color: '#ffffff'}, {at: 1, color: '#005a32'}],
  },
} as const satisfies PlanTreemapSpec;
const size = {width: 480, height: 300};

function frame(input: PlanTreemapSpec = source) {
  const result = planChart(input, size);
  if (result.status === 'invalid') throw new Error(JSON.stringify(result.diagnostic));
  return result.frame;
}

describe('Treemap color measurements', () => {
  it('resolves fill from color values without changing area, anchor or node depth', () => {
    const result = frame();
    const flat = result.series.flatMap(series => series.bars ?? []);
    const first = flat.find(bar => bar.pointId === 'first')!;
    const second = flat.find(bar => bar.pointId === 'second')!;
    expect(first.width * first.height).toBeCloseTo(second.width * second.height);
    const next = frame({
      ...source,
      root: {...source.root, children: [{...source.root.children[0],
        children: source.root.children[0].children.map(point => point.id === 'first' ? {...point, colorValue: 5} : point)}]},
    });
    expect(next.series).toEqual(result.series);
    expect(result.observations.find(point => point.id.pointId === 'first')).toMatchObject({
      value: 20, color: '#B00020', treemap: {depth: 2, colorValue: -2},
    });
    expect(next.observations.find(point => point.id.pointId === 'first')).toMatchObject({
      value: 20, treemap: {depth: 2, colorValue: 5},
    });
    expect(next.observations.find(point => point.id.pointId === 'first')?.color).not.toBe('#B00020');
    expect(result.observations.find(point => point.id.pointId === 'missing')).toMatchObject({
      value: 10, treemap: {depth: 2, colorValue: null, color: {type: 'missing', color: '#dddddd'}},
    });
    expect(result.annotations?.find(annotation => annotation.box?.pointId === 'first')?.text).toBe('first');
  });

  it('aligns the divergent color and visible midpoint to the physical zero in an asymmetric domain', () => {
    const result = frame({
      ...source,
      root: {id: 'market', children: [{id: 'zero', value: 20, colorValue: 0}, {id: 'high', value: 20, colorValue: 8}]},
    });
    expect(result.colorAxis).toMatchObject({domain: [-2, 8], midpoint: {value: 0, at: .2},
      stops: [{at: 0}, {at: .2}, {at: 1}]});
    expect(result.observations.find(point => point.id.pointId === 'zero')).toMatchObject({
      color: '#FFFFFF', treemap: {color: {type: 'continuous', value: 0, ratio: .2}},
    });
  });

  it('keeps auto color extents from source leaves and omits the scale for legacy group fills', () => {
    const {domain: _domain, midpoint: _midpoint, ...colorAxis} = source.colorAxis;
    const result = frame({...source, colorAxis});
    expect(result.colorAxis).toMatchObject({domain: [-2, 4], domainSource: 'source'});
    const {colorAxis: _scale, ...group} = source;
    const byGroup = frame(group);
    expect(byGroup.colorAxis).toBeUndefined();
    expect(byGroup.observations.find(point => point.id.pointId === 'first')?.color)
      .toBe(byGroup.observations.find(point => point.id.pointId === 'second')?.color);
  });

  it('rejects invalid midpoint and metrics on branches', () => {
    expect(planChart({...source, colorAxis: {...source.colorAxis, midpoint: -2}}, size)).toMatchObject({
      status: 'invalid', diagnostic: {reason: 'INVALID_TREEMAP_COLOR_AXIS', path: 'spec.colorAxis'},
    });
    expect(planChart({...source, root: {...source.root, colorValue: 1}} as unknown as PlanTreemapSpec, size)).toMatchObject({
      status: 'invalid', diagnostic: {reason: 'BRANCH_COLOR_METRIC'},
    });
  });
});
