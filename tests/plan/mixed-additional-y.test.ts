import {describe, expect, it} from 'vitest';
import {planChart} from '../../src/plan.js';
import type {PlanMixedSpec, PlanOptions} from '../../src/plan.js';

const source = {
  family: 'mixed',
  title: 'Rain, temperature, and pressure',
  axes: {
    x: {type: 'category', values: [{id: 'mon'}, {id: 'tue'}]},
    y: {type: 'linear', domain: [0, 400], title: 'mm'},
    secondaryY: {type: 'linear', domain: [10, 40], title: '°C'},
    additionalY: [{id: 'pressure', side: 'left', axis: {type: 'linear', domain: [900, 1100], reversed: true, title: 'hPa'}}],
  },
  series: [
    {type: 'column', id: 'rain', name: 'Rain', data: [{id: 'r1', x: 'mon', y: 200}, {id: 'r2', x: 'tue', y: 100}]},
    {type: 'line', id: 'temp', name: 'Air temperature', yAxis: 'secondary', data: [{id: 't1', x: 'mon', y: 25}, {id: 't2', x: 'tue', y: 25}]},
    {type: 'line', id: 'sea-level', name: 'Sea level', yAxis: 'pressure', data: [{id: 'p1', x: 'mon', y: 950}, {id: 'p2', x: 'tue', y: 1050}]},
  ],
} as const satisfies PlanMixedSpec;

function plan(spec: PlanMixedSpec = source, options: Partial<PlanOptions> = {}) {
  return planChart(spec, {width: 320, height: 300, ...options});
}

function frame(spec: PlanMixedSpec = source, options: Partial<PlanOptions> = {}) {
  const result = plan(spec, options);
  if (result.status === 'invalid') throw new Error(JSON.stringify(result.diagnostic));
  return result.frame;
}

describe('additional mixed value axes', () => {
  it('projects a third scale and preserves the original measurements and legacy fields', () => {
    const result = frame();
    expect(result.mixedAxes).toMatchObject({
      mode: 'dual-y',
      primary: {domain: [0, 400]},
      secondary: {domain: [10, 40]},
      series: [{id: 'rain', yAxis: 'primary'}, {id: 'temp', yAxis: 'secondary'}],
    });
    expect(result.additionalYAxes).toMatchObject([{
      id: 'pressure', side: 'left', title: 'hPa', domain: [900, 1100], displayed: [900, 1100],
      reversed: true, seriesIds: ['sea-level'],
    }]);
    expect(result.additionalYAxes?.[0]?.grid).toContainEqual({label: '900', value: 900, y: 14, type: 'number'});
    expect(result.secondaryGrid?.some(tick => tick.value === 40)).toBe(true);
    expect(result.observations.filter(point => point.valueAxisId === 'pressure')).toMatchObject([
      {id: {seriesId: 'sea-level', pointId: 'p1'}, value: 950, y: 82},
      {id: {seriesId: 'sea-level', pointId: 'p2'}, value: 1050, y: 218},
    ]);
  });

  it('maps the primary zoom by screen position and clips references on the assigned scale', () => {
    const result = frame(source, {
      viewport: {axes: 'xy', value: {x: {firstId: 'tue', lastId: 'tue'}, y: [0, 200]}},
      references: [
        {id: 'visible', axis: 'y', value: 1050, valueAxisId: 'pressure'},
        {id: 'outside', axis: 'y', value: 950, valueAxisId: 'pressure'},
      ],
      referenceBands: [{id: 'band', axis: 'y', from: 950, to: 1050, valueAxisId: 'pressure'}],
    });
    expect(result.additionalYAxes?.[0]?.displayed).toEqual([1000, 1100]);
    expect(result.mixedAxes?.secondary.displayed).toEqual([10, 25]);
    expect(result.observations.find(point => point.valueAxisId === 'pressure')).toMatchObject({value: 1050, y: 150});
    expect(result.observations.some(point => ['r1', 't1', 'p1'].includes(point.id.pointId))).toBe(false);
    expect(result.references).toMatchObject([
      {id: 'visible', status: 'visible', valueAxisId: 'pressure', line: {y1: 150, y2: 150}},
      {id: 'outside', status: 'outside', valueAxisId: 'pressure'},
    ]);
    expect(result.referenceBands?.[0]).toMatchObject({status: 'visible', valueAxisId: 'pressure', box: {y: 14, height: 136}});
  });

  it('supports a custom scale without the legacy secondary scale', () => {
    const {secondaryY: _, ...axes} = source.axes;
    const result = frame({
      ...source,
      axes: {...axes, additionalY: [{id: 'pressure', axis: source.axes.additionalY[0].axis}]},
      series: source.series.filter(series => !('yAxis' in series) || series.yAxis !== 'secondary'),
    });
    expect(result.mixedAxes).toBeUndefined();
    expect(result.secondaryGrid).toBeUndefined();
    expect(result.additionalYAxes?.[0]).toMatchObject({id: 'pressure', side: 'right', seriesIds: ['sea-level']});
  });

  it('reserves one category slot per column series across four scales', () => {
    const result = frame({
      ...source,
      axes: {
        ...source.axes,
        additionalY: [
          ...source.axes.additionalY,
          {id: 'wind', axis: {type: 'linear', domain: [0, 100], title: 'km/h'}},
        ],
      },
      series: [
        ...source.series.map(series => ({...series, type: 'column' as const})),
        {id: 'gust', name: 'Wind gust', type: 'column', yAxis: 'wind', data: [{id: 'w1', x: 'mon', y: 30}]},
      ],
    });
    expect(result.additionalYAxes?.map(axis => axis.id)).toEqual(['pressure', 'wind']);
    const bars = result.series.map(series => series.bars?.[0]);
    expect(bars).toHaveLength(4);
    for (const [index, bar] of bars.entries()) {
      expect(bar?.width).toBeCloseTo(bars[0]!.width);
      if (index > 0) expect(bars[index - 1]!.x + bars[index - 1]!.width).toBeLessThan(bar!.x);
    }
    expect(result.observations.find(point => point.valueAxisId === 'wind')).toMatchObject({value: 30});
  });

  it('retains the declared axis when hidden and leaves it unscaled when all its data are absent', () => {
    const hidden = frame(source, {hiddenSeriesIds: ['sea-level']});
    expect(hidden.additionalYAxes?.[0]?.domain).toEqual([900, 1100]);
    expect(hidden.observations.some(point => point.valueAxisId === 'pressure')).toBe(false);
    const unmeasured = frame({
      ...source,
      axes: {...source.axes, additionalY: [{id: 'pressure', axis: {type: 'linear'}}]},
      series: source.series.map(series => series.id === 'sea-level'
        ? {...series, data: series.data.map(point => ({...point, y: null}))}
        : series),
    });
    expect(unmeasured.additionalYAxes?.[0]).toMatchObject({domain: null, displayed: null, grid: []});
  });

  it('rejects duplicate IDs, undeclared assignments and invalid axis domains with actionable paths', () => {
    const extra = source.axes.additionalY[0];
    expect(plan({...source, axes: {...source.axes, additionalY: [extra, extra]}})).toMatchObject({
      status: 'invalid', diagnostic: {reason: 'BAD_ADDITIONAL_Y_AXIS_ID', path: 'axes.additionalY[1].id'},
    });
    expect(plan({...source, series: [...source.series.slice(0, 2), {...source.series[2], yAxis: 'typo'}]})).toMatchObject({
      status: 'invalid', diagnostic: {reason: 'UNKNOWN_MIXED_Y_AXIS', path: 'series[2].yAxis'},
    });
    expect(plan({...source, axes: {...source.axes, additionalY: [{...extra, axis: {...extra.axis, domain: [1100, 900]}}]}})).toMatchObject({
      status: 'invalid', diagnostic: {code: 'INVALID_DOMAIN', path: 'axes.additionalY[0].axis.domain'},
    });
    expect(plan(source, {references: [{id: 'invalid', axis: 'y', value: 1000, valueAxisId: 'typo'}]})).toMatchObject({
      status: 'invalid', diagnostic: {reason: 'BAD_ADDITIONAL_Y_REFERENCE', path: 'options.references[0].valueAxisId'},
    });
  });
});
