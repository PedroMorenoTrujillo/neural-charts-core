const dateLimit = 8.64e15;

/** Integer UTC epoch milliseconds, ordered from earliest to latest. */
export type FinancialTimeRange = readonly [number, number];
export type FinancialTimeBoundaryBias = 'earlier' | 'later';

/** A time scale with specified intervals removed from its elapsed duration. */
export interface FinancialTimeScale {
  readonly domain: FinancialTimeRange;
  readonly breaks: readonly FinancialTimeRange[];
  readonly duration: number;
  /** Returns null for a timestamp strictly inside a break or outside the domain. */
  toElapsed(timestamp: number): number | null;
  /** At a break's compressed coordinate, defaults to the later timestamp. */
  fromElapsed(elapsed: number, bias?: FinancialTimeBoundaryBias): number | null;
}

interface CompiledBreak {
  readonly start: number;
  readonly end: number;
  readonly elapsed: number;
  readonly removed: number;
}

function isUtcTimestamp(timestamp: number): boolean {
  return Number.isInteger(timestamp) && Math.abs(timestamp) <= dateLimit;
}

export function isTimeRange(range: unknown): range is FinancialTimeRange {
  return Array.isArray(range) && range.length === 2 && isUtcTimestamp(range[0]) && isUtcTimestamp(range[1]) && range[0] < range[1];
}

function previousBreak(breaks: readonly CompiledBreak[], value: number, field: 'start' | 'elapsed'): CompiledBreak | undefined {
  let low = 0, high = breaks.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (breaks[middle]![field] <= value) low = middle + 1;
    else high = middle;
  }
  return breaks[low - 1];
}

/** Build a host-independent, reversible scale over a bounded UTC timeline. */
export function createFinancialTimeScale(
  domain: FinancialTimeRange,
  breaks: readonly FinancialTimeRange[] = [],
): FinancialTimeScale {
  if (!isTimeRange(domain)) throw new RangeError('Invalid financial time domain');
  const [min, max] = domain, span = max - min;
  if (!Number.isSafeInteger(span)) throw new RangeError('Financial time domain span must be a safe integer');
  if (!Array.isArray(breaks)) throw new RangeError('Invalid financial time breaks');

  const sorted: [number, number][] = [];
  for (const range of breaks) {
    if (!isTimeRange(range)) throw new RangeError('Invalid financial time break');
    const start = Math.max(min, range[0]), end = Math.min(max, range[1]);
    if (start < end) sorted.push([start, end]);
  }
  sorted.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const range of sorted) {
    const previous = merged.at(-1);
    if (previous && range[0] <= previous[1]) previous[1] = Math.max(previous[1], range[1]);
    else merged.push(range);
  }

  let removed = 0;
  const compiled: CompiledBreak[] = merged.map(([start, end]) => {
    const elapsed = start - min - removed;
    removed += end - start;
    return {start, end, elapsed, removed};
  });
  const duration = span - removed;
  if (duration === 0) throw new RangeError('Financial time breaks remove the entire domain');

  return Object.freeze({
    domain: Object.freeze([min, max] as const),
    breaks: Object.freeze(merged.map(range => Object.freeze(range))),
    duration,
    toElapsed(timestamp: number): number | null {
      if (!Number.isInteger(timestamp) || timestamp < min || timestamp > max) return null;
      const gap = previousBreak(compiled, timestamp, 'start');
      if (gap && timestamp < gap.end) return timestamp === gap.start ? gap.elapsed : null;
      return timestamp - min - (gap?.removed ?? 0);
    },
    fromElapsed(elapsed: number, bias: FinancialTimeBoundaryBias = 'later'): number | null {
      if (!Number.isInteger(elapsed) || elapsed < 0 || elapsed > duration) return null;
      if (bias !== 'earlier' && bias !== 'later') throw new RangeError('Invalid financial time boundary bias');
      const gap = previousBreak(compiled, elapsed, 'elapsed');
      if (gap && elapsed === gap.elapsed) return bias === 'earlier' ? gap.start : gap.end;
      return min + (elapsed + (gap?.removed ?? 0));
    },
  });
}
