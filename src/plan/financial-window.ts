export interface FinancialWindowPoint {
  readonly id: string;
  readonly x: number;
  readonly value: number | null;
}

export type FinancialWindowTransform = 'difference' | 'percent' | 'cumulative';

export interface FinancialWindowResult {
  readonly baseline: Readonly<FinancialWindowPoint & { value: number }> | null;
  readonly points: readonly Readonly<FinancialWindowPoint & { sourceValue: number | null }>[];
}

/**
 * Transform points within a closed UTC epoch-millisecond window.
 * The first present value provides the comparison baseline. A zero baseline
 * leaves percentage changes undefined. Gaps do not reset cumulative sums.
 */
export function transformFinancialWindow(
  data: readonly FinancialWindowPoint[],
  window: readonly [number, number],
  transform: FinancialWindowTransform,
): FinancialWindowResult {
  if (!Array.isArray(window) || window.length !== 2 ||
      !window.every(value => Number.isSafeInteger(value) && Math.abs(value) <= 8.64e15) || window[0] > window[1]) {
    throw new RangeError('Invalid financial window');
  }
  if (transform !== 'difference' && transform !== 'percent' && transform !== 'cumulative') {
    throw new RangeError('Unsupported financial window transform');
  }
  if (!Array.isArray(data) || data.length > 100_000) throw new RangeError('Financial window input limit');

  const [start, end] = window;
  const seen = new Set<string>();
  const points: FinancialWindowResult['points'][number][] = [];
  let baseline: FinancialWindowResult['baseline'] = null;
  let latest = -Infinity;
  let sum = 0, compensation = 0;
  for (const point of data) {
    if (!point || typeof point.id !== 'string' || !point.id.length || seen.has(point.id) ||
        !Number.isSafeInteger(point.x) || Math.abs(point.x) > 8.64e15 || point.x < latest ||
        (point.value !== null && !Number.isFinite(point.value))) {
      throw new RangeError('Expected finite financial values, unique IDs and ascending timestamps');
    }
    seen.add(point.id);
    latest = point.x;
    if (point.x < start || point.x > end) continue;

    const sourceValue = point.value;
    let value: number | null = null;
    if (sourceValue !== null) {
      if (transform === 'cumulative') {
        const next = sum + sourceValue;
        compensation += Math.abs(sum) >= Math.abs(sourceValue)
          ? (sum - next) + sourceValue : (sourceValue - next) + sum;
        sum = next;
        value = sum + compensation;
      } else {
        baseline ??= Object.freeze({ id: point.id, x: point.x, value: sourceValue });
        const base = baseline.value;
        const difference = sourceValue - base;
        if (transform === 'difference') value = difference;
        else if (base !== 0) {
          value = (Number.isFinite(difference) ? difference / Math.abs(base)
            : sourceValue / Math.abs(base) - Math.sign(base)) * 100;
        }
      }
    }
    if (value !== null && !Number.isFinite(value)) throw new RangeError('Financial window result exceeds numeric limits');
    points.push(Object.freeze({ id: point.id, x: point.x, sourceValue, value }));
  }
  return Object.freeze({ baseline, points: Object.freeze(points) });
}
