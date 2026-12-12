/** An original line observation. A null value starts or continues a gap. */
export interface LineEnvelopePoint {
  readonly id: string;
  readonly x: number;
  readonly y: number | null;
}

export {createDenseScatterIndex, type DenseScatterPoint, type DenseScatterBounds, type DenseScatterIndex} from './dense-scatter.js';

/** Sampling limits for one visible window, expressed in source X units. */
export interface LineEnvelopeWindow {
  readonly min: number;
  readonly max: number;
  /** Number of X buckets. Defaults to 1,000. */
  readonly buckets?: number;
  /** Maximum number of returned originals. Defaults to 8,000. */
  readonly maxPoints?: number;
}

/** A successful window or a budget overflow caused by extrema or gap boundaries. */
export type LineEnvelopeResult<T> =
  | Readonly<{ status: 'ok'; points: readonly T[]; reduced: boolean }>
  | Readonly<{ status: 'budget'; maxPoints: number }>;

/** Immutable index over an ordered line series. */
export interface LineEnvelope<T extends LineEnvelopePoint> {
  select(window: LineEnvelopeWindow): LineEnvelopeResult<T>;
  /** Iterate the original immutable observations in input order without allocating a new array. */
  originals(): IterableIterator<T>;
}

// Small blocks also accelerate zoom windows with only dozens of observations per bucket.
const blockSize = 32;

/**
 * Index ordered originals for repeated viewport sampling. Keeps original IDs,
 * endpoints and extrema of each measured run in a bucket, plus null gaps.
 * The supplied observations must remain immutable for the life of the index.
 */
export function createLineEnvelope<T extends LineEnvelopePoint>(input: readonly T[]): LineEnvelope<T> {
  const source = input.slice();
  const size = source.length;
  let previousX = -Infinity;
  const lows = new Int32Array(Math.ceil(size / blockSize)).fill(-1);
  const highs = new Int32Array(lows.length).fill(-1);
  const gaps = new Uint8Array(lows.length);
  for (let i = 0; i < size; i++) {
    const point = source[i];
    if (!point || typeof point.id !== 'string' || !Number.isFinite(point.x) ||
        point.x < previousX ||
        (point.y !== null && !Number.isFinite(point.y))) {
      throw new RangeError('Invalid or unordered line observation at index ' + i);
    }
    previousX = point.x;
    const block = Math.floor(i / blockSize);
    if (point.y === null) {
      gaps[block] = 1;
    } else {
      if (lows[block] === -1 || point.y < source[lows[block]!]!.y!) lows[block] = i;
      if (highs[block] === -1 || point.y > source[highs[block]!]!.y!) highs[block] = i;
    }
  }

  function boundary(x: number, inclusive: boolean, low = 0, high = size) {
    while (low < high) {
      const mid = low + Math.floor((high - low) / 2);
      const value = source[mid]!.x;
      if (inclusive ? value <= x : value < x) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  return {
    originals: () => source.values(),
    select({min, max, buckets = 1000, maxPoints = 8000}) {
      const span = max - min;
      if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(span) || span < 0 ||
          !Number.isInteger(buckets) || buckets < 1 || buckets > 65536 ||
          !Number.isInteger(maxPoints) || maxPoints < 1 || maxPoints > 100000) {
        throw new RangeError('Invalid line envelope window or budget');
      }
      const first = boundary(min, false);
      const end = boundary(max, true, first);
      if (!size || first === size || end === 0) return {status: 'ok', points: [], reduced: false};
      const from = Math.max(0, first - 1);
      const to = Math.min(end + 1, size);
      if (to - from <= Math.min(buckets, maxPoints)) {
        return {status: 'ok', points: source.slice(from, to), reduced: false};
      }

      const picked: T[] = [];
      let previous = -1;
      function emit(index: number) {
        if (index <= previous) return true;
        if (picked.length === maxPoints) return false;
        picked.push(source[index]!);
        previous = index;
        return true;
      }
      const overBudget = {status: 'budget', maxPoints} as const;
      if (from < first && !emit(from)) return overBudget;
      let start = first;
      let inGap = from < first && source[from]!.y === null;
      for (let b = 1; b <= buckets && start < end; b++) {
        const stop = b === buckets ? end : boundary(min + span * (b / buckets), false, start, end);
        if (start >= stop) continue;
        let run = -1, low = -1, high = -1;
        function extrema(lo: number, hi: number) {
          if (low === -1 || source[lo]!.y! < source[low]!.y!) low = lo;
          if (high === -1 || source[hi]!.y! > source[high]!.y!) high = hi;
        }
        function flush(last: number) {
          if (run === -1) return true;
          const ok = emit(run) && emit(Math.min(low, high)) && emit(Math.max(low, high)) && emit(last);
          run = low = high = -1;
          return ok;
        }
        while (start < stop) {
          const block = Math.floor(start / blockSize);
          if (start % blockSize === 0 && start + blockSize <= stop && !gaps[block]) {
            if (run === -1) run = start;
            extrema(lows[block]!, highs[block]!);
            inGap = false;
            start += blockSize;
          } else if (source[start]!.y === null) {
            if (!flush(start - 1) || (!inGap && !emit(start))) return overBudget;
            inGap = true;
            start++;
          } else {
            if (run === -1) run = start;
            extrema(start, start);
            inGap = false;
            start++;
          }
        }
        if (!flush(stop - 1)) return overBudget;
      }
      if (end < to && !emit(end)) return overBudget;
      return {status: 'ok', points: picked, reduced: picked.length < to - from};
    },
  };
}
