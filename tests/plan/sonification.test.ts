import { describe, expect, it } from 'vitest';
import { planSonification } from '../../src/audio.js';

describe('sonification plan', () => {
  it('uses shared time, reserves gaps, separates tracks and preserves original values', () => {
    const plan = planSonification({
      durationMs: 1000,
      tracks: [
        { id: 'value', midiRange: [69, 81], instrument: 'triangle', samples: [
          { id: 'high', time: 20, value: 100 },
          { id: 'absent', time: 10, value: null },
          { id: 'low', time: 0, value: 0, label: 'Zero' },
        ] },
        { id: 'second', samples: [{ id: 'point', time: 10, value: 5 }] },
      ],
      cues: [{ id: 'cue', time: 10, label: 'Target' }],
    });
    expect(plan.events.map(event => [event.id, event.trackId, event.value, event.startMs]))
      .toEqual([['low', 'value', 0, 0], ['point', 'second', 5, 500], ['cue', null, null, 500], ['high', 'value', 100, 1000]]);
    expect(plan.events[0]).toMatchObject({ label: 'Zero', frequencyHz: 440, instrument: 'triangle' });
    expect(plan.events[3]?.frequencyHz).toBe(880);
    expect(plan.durationMs).toBe(1090);
    expect(Object.isFrozen(plan.events[0])).toBe(true);
  });

  it('keeps bounded positive notes with very large values and explicit visible time', () => {
    const plan = planSonification({
      timeDomain: [-1e308, 1e308],
      tracks: [{ id: 'source', samples: [-1e308, 0, 1e308].map((time, index) => ({ id: String(index), time, value: time })) }],
    });
    expect(plan.events.map(event => event.startMs)).toEqual([0, 1500, 3000]);
    expect(plan.events.every(event => Number.isFinite(event.frequencyHz) && event.frequencyHz > 0)).toBe(true);
  });

  it('reports invalid controls and returns an empty immutable plan for absent observations', () => {
    expect(() => planSonification({ tracks: [{ id: 'a', volume: 2, samples: [] }] })).toThrow(RangeError);
    expect(() => planSonification({ tracks: [{ id: 'a', samples: [
      { id: 'duplicate', time: 0, value: 10 }, { id: 'duplicate', time: 1, value: 20 },
    ] }] })).toThrow(RangeError);
    const plan = planSonification({ tracks: [{ id: 'a', samples: [{ id: 'missing', time: 0, value: null }] }] });
    expect(plan.durationMs).toBe(0);
    expect(plan.events).toEqual([]);
  });
});
