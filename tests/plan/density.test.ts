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

test('counts and nearest match exhaustive queries across cell and viewport boundaries', () => {
  const points = Array.from({length: 4097}, (_, i) => ({
    id: String(i), x: ((i * 197) % 257) / 256, y: ((i * 691) % 383) / 382,
  }));
  const index = createDenseScatterIndex(points);
  for (const [left, right, bottom, top] of [
    [0, 1, 0, 1], [.25, .75, .125, .875], [.5, .5, 0, 1], [0, 1, 0, 0],
    [0, 0, 0, 0], [-4, -1, 0, 1], [.50001, .50002, .7, .8], [-1, 2, -2, 1],
  ] as const) {
    const bounds = {left, right, bottom, top};
    const visible = points.filter(p => p.x >= left && p.x <= right && p.y >= bottom && p.y <= top);
    const dx = right - left || 1, dy = top - bottom || 1;
    for (const n of [1, 12, 128, 257]) {
      const expected = new Uint32Array(n * n);
      for (const point of visible) {
        const col = Math.min(n - 1, Math.floor((point.x - left) / dx * n));
        const row = Math.min(n - 1, Math.floor((point.y - bottom) / dy * n));
        expected[row * n + col]!++;
      }
      assert.deepEqual(index.sample(bounds, n, n), expected);
    }
    for (let i = 0; i <= 16; i++) {
      const x = left + (right - left) * i / 16, y = bottom + (top - bottom) * (16 - i) / 16;
      const d = (p: typeof points[number]) => ((p.x - x) / dx) ** 2 + ((p.y - y) / dy) ** 2;
      const nearest = visible.reduce<typeof points[number] | undefined>((a, b) => !a || d(b) < d(a) ? b : a, undefined);
      assert.equal(index.nearest(bounds, x, y), nearest);
    }
  }
});

test('preserves repeated timestamps, tied extrema, gap transitions and input array ownership', () => {
  const source = Array.from({length: 256}, (_, i) => ({
    id: String(i), x: Math.floor(i / 2), y: i >= 63 && i <= 97 ? null : i % 4,
  }));
  const index = createLineEnvelope(source);
  const original = source.slice();
  source.reverse();
  assert.deepEqual([...index.originals()], original);
  const result = index.select({min: 0, max: 127, buckets: 1});
  assert.deepEqual(result, {status: 'ok', reduced: true, points: [0, 3, 62, 63, 98, 99, 100, 255].map(i => original[i])});
  assert.deepEqual(index.select({min: 15, max: 15}), {status: 'ok', reduced: false, points: original.slice(29, 33)});
});
