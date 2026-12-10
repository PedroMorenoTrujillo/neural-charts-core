import {describe, expect, it} from 'vitest';
import {groupFinancialOhlc, groupFinancialOhlcForWindow, type PlanFinancialPoint} from '../../src/financial.js';

const minute = 60_000, hour = 60 * minute;
const candle = (id: string, x: number, close: number, volume = 1): PlanFinancialPoint =>
  ({id, x, open: close - 1, high: close + 2, low: close - 2, close, volume});
const gap = (id: string, x: number): PlanFinancialPoint =>
  ({id, x, open: null, high: null, low: null, close: null});

describe('window-aware financial grouping', () => {
  it('uses the smallest occupied UTC unit that fits and only aggregates rows in the inclusive window', () => {
    const points = [
      candle('before', 0, 1000),
      candle('first', minute, 10, 4),
      candle('second', minute * 2, 20, 7),
      gap('gap', hour),
      gap('last', hour + minute),
      candle('after', hour + minute * 2, 2000),
    ];
    const window = [minute, hour + minute] as const;
    const result = groupFinancialOhlcForWindow(points, {window, width: 16});
    expect(result).toMatchObject({window, visibleDomain: window, unit: 'hour', targetBuckets: 2, fitsTarget: true});
    expect(result.buckets).toEqual(groupFinancialOhlc(points.slice(1, -1), 'hour'));
    expect(result.buckets).toMatchObject([
      {point: {x: 0, open: 9, high: 22, low: 8, close: 20, volume: 11}, sourceIds: ['first', 'second']},
      {point: {x: hour, open: null, high: null, low: null, close: null, volume: null}, sourceIds: ['gap', 'last']},
    ]);
  });

  it('preserves exact timestamps, display fields and IDs when the visible rows fit', () => {
    const first = {...candle('first', 1234, 10), title: 'Market open'};
    const second = gap('second', 2345);
    const result = groupFinancialOhlcForWindow([first, second], {window: [1000, 3000], width: 50, minPixelsPerGroup: 20});
    expect(result).toMatchObject({
      window: [1000, 3000], visibleDomain: [1234, 2345], unit: null, targetBuckets: 2, fitsTarget: true,
      buckets: [{point: first, sourceIds: ['first']}, {point: second, sourceIds: ['second']}],
    });
    expect(result.buckets[0]?.point).not.toBe(first);
    expect(Object.isFrozen(result.buckets[0]?.point)).toBe(true);
    expect(Object.isFrozen(result.visibleDomain)).toBe(true);
    expect(Object.isFrozen(first)).toBe(false);
  });

  it('reports an empty window and allows a window at one instant', () => {
    const point = candle('point', 100, 10);
    expect(groupFinancialOhlcForWindow([point], {window: [200, 200], width: 50})).toEqual({
      window: [200, 200], visibleDomain: null, unit: null, targetBuckets: 6, fitsTarget: true, buckets: [],
    });
    expect(groupFinancialOhlcForWindow([point], {window: [100, 100], width: 1})).toMatchObject({
      window: [100, 100], visibleDomain: [100, 100], unit: null, targetBuckets: 1,
      buckets: [{sourceIds: ['point']}],
    });
  });

  it('returns all month buckets and reports an unreachable density instead of dropping samples', () => {
    const points = [
      candle('january', Date.UTC(2024, 0, 31, 12), 10),
      candle('february', Date.UTC(2024, 1, 29, 12), 20),
      candle('march', Date.UTC(2024, 2, 4), 30),
    ];
    const window = [Date.UTC(2024, 0, 1), Date.UTC(2024, 2, 4)] as const;
    const result = groupFinancialOhlcForWindow(points, {window, width: 16});
    expect(result).toMatchObject({unit: 'month', targetBuckets: 2, fitsTarget: false});
    expect(result.buckets.map(bucket => bucket.point.x)).toEqual([Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 1), Date.UTC(2024, 2, 1)]);
    expect(result.buckets.flatMap(bucket => bucket.sourceIds)).toEqual(['january', 'february', 'march']);
  });

  it('validates date and density boundaries and rejects out-of-order or duplicate source rows', () => {
    const points = [candle('a', 100, 10), candle('b', 200, 20)];
    expect(() => groupFinancialOhlcForWindow(points, {window: [200, 100], width: 50})).toThrow('Invalid financial grouping window');
    expect(() => groupFinancialOhlcForWindow(points, {window: [0, Infinity], width: 50})).toThrow('Invalid financial grouping window');
    expect(() => groupFinancialOhlcForWindow(points, {window: [0, 100], width: 50, minPixelsPerGroup: 0})).toThrow('Invalid financial grouping density');
    expect(() => groupFinancialOhlcForWindow(points.toReversed(), {window: [0, 10], width: 50})).toThrow('unique, ordered');
    expect(() => groupFinancialOhlcForWindow([points[0]!, {...points[1]!, id: 'a'}], {window: [0, 10], width: 50})).toThrow('unique, ordered');
  });
});
