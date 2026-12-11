import { describe, expect, it } from 'vitest';
import { transformFinancialWindow } from '../../src/financial.js';

const series = [
  { id: 'outside', x: 1, value: 100 },
  { id: 'missing', x: 2, value: null },
  { id: 'base', x: 3, value: -20 },
  { id: 'change', x: 4, value: -10 },
  { id: 'gap', x: 5, value: null },
  { id: 'later', x: 6, value: 30 },
];

describe('financial window transforms', () => {
  it('uses the first present value in the window and preserves original observations', () => {
    const result = transformFinancialWindow(series, [2, 5], 'percent');
    expect(result.baseline).toEqual(series[2]);
    expect(result.points.map(point => point.value)).toEqual([null, 0, 50, null]);
    expect(result.points.map(point => [point.id, point.x, point.sourceValue]))
      .toEqual(series.slice(1, 5).map(point => [point.id, point.x, point.value]));
    expect(transformFinancialWindow(series, [4, 6], 'difference').points.map(point => point.value))
      .toEqual([0, null, 40]);
  });

  it('keeps gaps and small contributions across large cancellations', () => {
    const result = transformFinancialWindow([
      { id: 'a', x: 1, value: 1e15 },
      { id: 'b', x: 2, value: .001 },
      { id: 'missing', x: 3, value: null },
      { id: 'c', x: 4, value: -1e15 },
    ], [1, 4], 'cumulative');
    expect(result.baseline).toBeNull();
    expect(result.points.map(point => point.value)).toEqual([1e15, 1e15, null, .001]);
  });

  it('handles a zero baseline, an empty range and an unrepresentable result', () => {
    const zero = [{ id: 'a', x: 1, value: 0 }, { id: 'b', x: 2, value: 30 }];
    expect(transformFinancialWindow(zero, [1, 2], 'percent').points.map(point => point.value))
      .toEqual([null, null]);
    expect(transformFinancialWindow(zero, [3, 5], 'difference')).toEqual({ baseline: null, points: [] });
    expect(() => transformFinancialWindow([
      { id: 'a', x: 1, value: Number.MAX_VALUE }, { id: 'b', x: 2, value: -Number.MAX_VALUE },
    ], [1, 2], 'difference')).toThrow(RangeError);
  });

  it('rejects invalid window boundaries and out-of-order sources', () => {
    expect(() => transformFinancialWindow(series, [4, 2], 'percent')).toThrow(RangeError);
    expect(() => transformFinancialWindow([...series].reverse(), [1, 6], 'percent')).toThrow(RangeError);
  });
});
