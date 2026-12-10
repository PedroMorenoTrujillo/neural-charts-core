import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {createDenseScatterIndex, createLineEnvelope, type LineEnvelopePoint} from '../../dist/density.js';

test('preserves ordered extrema, original objects and gaps at 500,000 samples', () => {
  const count = 500_000;
  const values: LineEnvelopePoint[] = Array.from({length: count}, (_, x) => ({
    id: 'm-' + x, x, y: x === 103_204 ? 10000 : x === 211_321 ? -10000
      : x >= 23_085 && x <= 23_400 ? null : Math.sin(x / 190),
  }));
  const index = createLineEnvelope(values);
  const result = index.select({min: 0, max: count - 1, buckets: 800, maxPoints: 3500});
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  assert.equal(result.reduced, true);
  assert.ok(result.points.length < 3300);
  assert.ok(result.points.includes(values[103_204]!));
  assert.ok(result.points.includes(values[211_321]!));
  assert.ok(result.points.includes(values[23_085]!));
  assert.equal(result.points.filter(point => point.y === null).length, 1);
  assert.ok(result.points.every((point, i, points) => i === 0 || point.x > points[i - 1]!.x));
  const exact = index.select({min: 103_203, max: 103_205});
  assert.deepEqual(exact, {status: 'ok', points: values.slice(103_202, 103_207), reduced: false});
});

test('reports gaps exceeding the budget and keeps clipping neighbours', () => {
  const source = Array.from({length: 80}, (_, x) => ({x, y: x % 2 ? x : null, id: String(x)}));
  const index = createLineEnvelope(source);
  assert.deepEqual(index.select({min: 0, max: 79, buckets: 1, maxPoints: 8}), {status: 'budget', maxPoints: 8});
  assert.deepEqual(index.select({min: 10.1, max: 10.9}), {status: 'ok', points: source.slice(10, 12), reduced: false});
  assert.deepEqual(index.select({min: 90, max: 100}), {status: 'ok', points: [], reduced: false});
  assert.throws(() => index.select({min: 3, max: 1}), RangeError);
  assert.throws(() => createLineEnvelope([source[2]!, source[1]!]), RangeError);
});

test('aggregates one million scatter observations and finds exact original points', () => {
  const points = Array.from({length: 1_000_000}, (_, i) => ({id: 'p-' + i, x: i % 1000, y: Math.floor(i / 1000)}));
  const index = createDenseScatterIndex(points);
  const full = {left: 0, right: 999, bottom: 0, top: 999};
  const counts = index.sample(full, 40, 40);
  assert.equal(counts.reduce((sum, count) => sum + count, 0), 1_000_000);
  assert.equal(counts[0], 625);
  assert.equal(counts[counts.length - 1], 625);
  const region = {left: 101, right: 201, bottom: 141, top: 291};
  assert.equal(index.sample(region, 3, 10).reduce((sum, count) => sum + count, 0), 15_251);
  assert.equal(index.nearest(region, 107.1, 200.7), points[201_107]);
  assert.equal(index.nearest(full, 2.5, 1), points[1002]);
  assert.throws(() => index.sample(region, 1000, 1000), RangeError);
});
