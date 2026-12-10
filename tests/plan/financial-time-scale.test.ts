import {describe, expect, it} from 'vitest';
import {createFinancialTimeScale} from '../../src/financial.js';
import type {FinancialTimeRange} from '../../src/financial.js';

describe('discontinuous financial time scale', () => {
  it('joins overlap and touching breaks, clamps edges and retains the input objects', () => {
    const domain: [number, number] = [100, 200];
    const breaks: [number, number][] = [[195, 220], [130, 170], [120, 140], [170, 172], [75, 110], [220, 240]];
    const original = JSON.stringify({domain, breaks});
    const scale = createFinancialTimeScale(domain, breaks);
    expect(scale.breaks).toEqual([[100, 110], [120, 172], [195, 200]]);
    expect(scale.duration).toBe(33);
    expect(JSON.stringify({domain, breaks})).toBe(original);
    expect(Object.isFrozen(scale.domain)).toBe(true);
    expect(Object.isFrozen(scale.breaks[0])).toBe(true);
    domain[0] = 50;
    breaks[0]![0] = 192;
    expect(scale.domain).toEqual([100, 200]);
    expect(scale.breaks.at(-1)).toEqual([195, 200]);
  });

  it('maps both break edges and uses the requested bias, including at the scale boundaries', () => {
    const scale = createFinancialTimeScale([0, 100], [[0, 10], [30, 70], [90, 100]]);
    expect(scale.duration).toBe(40);
    for (const [earlier, later, elapsed] of [[0, 10, 0], [30, 70, 20], [90, 100, 40]] as const) {
      expect(scale.toElapsed(earlier)).toBe(elapsed);
      expect(scale.toElapsed(later)).toBe(elapsed);
      expect(scale.fromElapsed(elapsed, 'earlier')).toBe(earlier);
      expect(scale.fromElapsed(elapsed)).toBe(later);
      expect(scale.toElapsed(earlier + 1)).toBeNull();
    }
    expect(scale.fromElapsed(21)).toBe(71);
    expect(scale.toElapsed(71)).toBe(21);
    expect(scale.toElapsed(-1)).toBeNull();
    expect(scale.fromElapsed(41)).toBeNull();
    expect(scale.fromElapsed(1.5)).toBeNull();
    expect(scale.toElapsed(NaN)).toBeNull();
  });

  it('preserves milliseconds on either side of a market weekend crossing a daylight-saving change', () => {
    const close = Date.parse('2026-03-06T16:00:00-05:00');
    const open = Date.parse('2026-03-09T09:30:00-04:00');
    const scale = createFinancialTimeScale([close - 60_000, open + 60_000], [[close, open]]);
    expect(scale.duration).toBe(120_000);
    expect(scale.toElapsed(close - 1)).toBe(59_999);
    expect(scale.toElapsed(open + 1)).toBe(60_001);
    expect(scale.fromElapsed(60_000, 'earlier')).toBe(close);
    expect(scale.fromElapsed(60_000)).toBe(open);
    expect(scale.fromElapsed(60_001)).toBe(open + 1);
  });

  it('matches a direct displacement model and round-trips retained milliseconds', () => {
    const domain = [-80, 140] as const;
    const breaks = [[-70, -55], [-20, 0], [21, 33], [85, 110]] as const satisfies readonly FinancialTimeRange[];
    const scale = createFinancialTimeScale(domain, breaks);
    for (let timestamp = domain[0]; timestamp <= domain[1]; timestamp++) {
      const gap = breaks.find(([start, end]) => timestamp > start && timestamp < end);
      const elapsed = timestamp - domain[0] - breaks.reduce((sum, [start, end]) => sum + Math.max(0, Math.min(timestamp, end) - start), 0);
      expect(scale.toElapsed(timestamp)).toBe(gap ? null : elapsed);
      if (!gap) {
        const bias = breaks.some(([start]) => timestamp === start) ? 'earlier' : 'later';
        expect(scale.fromElapsed(elapsed, bias)).toBe(timestamp);
      }
    }
    for (let elapsed = 0; elapsed <= scale.duration; elapsed++) {
      expect(scale.toElapsed(scale.fromElapsed(elapsed)!)).toBe(elapsed);
    }
  });

  it('validates domain, intervals, bias and safe exact millisecond arithmetic', () => {
    expect(() => createFinancialTimeScale([20, 20])).toThrow('Invalid financial time domain');
    expect(() => createFinancialTimeScale([0.5, 20])).toThrow('Invalid financial time domain');
    expect(() => createFinancialTimeScale([-8.64e15, 8.64e15])).toThrow('safe integer');
    expect(() => createFinancialTimeScale([0, 10], [[9, 8]])).toThrow('Invalid financial time break');
    expect(() => createFinancialTimeScale([0, 10], [[-5, 5], [5, 15]])).toThrow('entire domain');
    const min = -600_000_000_000_000, max = min + Number.MAX_SAFE_INTEGER;
    const scale = createFinancialTimeScale([min, max], [[min + 1, min + 2]]);
    expect(scale.duration).toBe(Number.MAX_SAFE_INTEGER - 1);
    expect(scale.fromElapsed(scale.duration - 1)).toBe(max - 1);
    expect(scale.toElapsed(max - 1)).toBe(scale.duration - 1);
    expect(() => scale.fromElapsed(0, 'nearest' as 'later')).toThrow('Invalid financial time boundary bias');
  });
});
