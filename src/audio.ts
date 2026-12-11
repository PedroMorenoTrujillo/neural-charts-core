export type SonificationInstrument = 'sine' | 'triangle' | 'square' | 'sawtooth';
export type SonificationRange = readonly [minimum: number, maximum: number];

export interface SonificationSample {
  readonly id: string;
  readonly time: number;
  readonly value: number | null;
  readonly label?: string;
}

export interface SonificationTrack {
  readonly id: string;
  readonly samples: readonly SonificationSample[];
  readonly instrument?: SonificationInstrument;
  readonly valueDomain?: SonificationRange;
  readonly midiRange?: SonificationRange;
  readonly volume?: number;
  readonly noteMs?: number;
}

export interface SonificationCue {
  readonly id: string;
  readonly time: number;
  readonly label: string;
  readonly midi?: number;
  readonly volume?: number;
  readonly noteMs?: number;
}

export interface SonificationOptions {
  readonly tracks: readonly SonificationTrack[];
  readonly cues?: readonly SonificationCue[];
  readonly timeDomain?: SonificationRange;
  /** Position of the latest note or cue, before its tail. Defaults to 3000 ms. */
  readonly durationMs?: number;
}

/** Time and pitch in the returned plan use milliseconds and hertz. */
export interface SonificationEvent {
  readonly id: string;
  readonly trackId: string | null;
  readonly label: string;
  readonly time: number;
  readonly value: number | null;
  readonly startMs: number;
  readonly durationMs: number;
  readonly frequencyHz: number;
  readonly volume: number;
  readonly instrument: SonificationInstrument;
}

export interface SonificationPlan {
  readonly events: readonly SonificationEvent[];
  readonly durationMs: number;
  readonly timeDomain: SonificationRange | null;
}

const instruments = new Set<SonificationInstrument>(['sine', 'triangle', 'square', 'sawtooth']);
const bounded = (value: number, low: number, high: number, label: string) => {
  if (!Number.isFinite(value) || value < low || value > high) throw new RangeError('Invalid sonification ' + label);
  return value;
};
function checkedRange(value: SonificationRange, label: string) {
  if (!Array.isArray(value) || value.length !== 2 ||
      !Number.isFinite(value[0]) || !Number.isFinite(value[1]) || value[1] < value[0]) {
    throw new RangeError('Invalid sonification ' + label);
  }
  return Object.freeze([value[0], value[1]] as const);
}
function fraction(value: number, [minimum, maximum]: SonificationRange): number {
  if (minimum === maximum) return .5;
  if (value <= minimum) return 0;
  if (value >= maximum) return 1;
  const span = maximum - minimum;
  return Number.isFinite(span) ? (value - minimum) / span
    : (value / 2 - minimum / 2) / (maximum / 2 - minimum / 2);
}
function include(range: [number, number], value: number) {
  range[0] = Math.min(range[0], value);
  range[1] = Math.max(range[1], value);
}
function checkKey(id: string, ids: Set<string>) {
  if (typeof id !== 'string' || !id || id.length > 200 || ids.has(id)) throw new RangeError('Invalid sonification identity');
  ids.add(id);
}

/** Pure audio plan. A null sample reserves its time but creates no note. */
export function planSonification(options: SonificationOptions): SonificationPlan {
  if (!Array.isArray(options.tracks) || options.tracks.length > 16 ||
      (options.cues !== undefined && !Array.isArray(options.cues))) throw new RangeError('Invalid sonification tracks or cues');
  const durationMs = bounded(options.durationMs ?? 3000, 100, 60_000, 'duration');
  const times: [number, number] = [Infinity, -Infinity];
  const trackIds = new Set<string>();
  const cues = options.cues ?? [];
  let count = cues.length;
  for (const track of options.tracks) {
    if (!Array.isArray(track.samples)) throw new RangeError('Invalid sonification samples');
    count += track.samples.length;
  }
  if (count > 4096) throw new RangeError('Sonification sample limit');
  const tracks = options.tracks.map(track => {
    checkKey(track.id, trackIds);
    const ids = new Set<string>();
    const domain: [number, number] = [Infinity, -Infinity];
    for (const sample of track.samples) {
      checkKey(sample.id, ids);
      if (!Number.isFinite(sample.time) || (sample.value !== null && !Number.isFinite(sample.value))) {
        throw new RangeError('Invalid sonification sample');
      }
      include(times, sample.time);
      if (sample.value !== null) include(domain, sample.value);
    }
    const values = track.valueDomain ? checkedRange(track.valueDomain, 'value domain') : domain;
    const midi = checkedRange(track.midiRange ?? [48, 84], 'MIDI range');
    midi.forEach(note => bounded(note, 0, 127, 'pitch'));
    const instrument = track.instrument ?? 'sine';
    if (!instruments.has(instrument)) throw new RangeError('Invalid sonification instrument');
    return { track, values, midi, instrument, volume: bounded(track.volume ?? .18, 0, 1, 'volume'),
      noteMs: bounded(track.noteMs ?? 90, 15, 2000, 'note time') };
  });
  const cueIds = new Set<string>();
  for (const cue of cues) {
    checkKey(cue.id, cueIds);
    if (!Number.isFinite(cue.time) || typeof cue.label !== 'string' || !cue.label) throw new RangeError('Invalid sonification cue');
    include(times, cue.time);
    bounded(cue.midi ?? 72, 0, 127, 'cue pitch');
    bounded(cue.noteMs ?? 140, 15, 2000, 'cue note time');
    bounded(cue.volume ?? .22, 0, 1, 'cue volume');
  }
  const timeDomain = options.timeDomain ? checkedRange(options.timeDomain, 'time domain')
    : Number.isFinite(times[0]) ? Object.freeze(times) : null;
  const events: SonificationEvent[] = [];
  if (timeDomain) {
    const visible = (time: number) => time >= timeDomain[0] && time <= timeDomain[1];
    const start = (time: number) => (timeDomain[0] === timeDomain[1] ? 0 : fraction(time, timeDomain)) * durationMs;
    const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
    for (const { track, values, midi, instrument, volume, noteMs } of tracks) for (const sample of track.samples) {
      if (sample.value === null || !visible(sample.time)) continue;
      const pitch = midi[0] + fraction(sample.value, values) * (midi[1] - midi[0]);
      events.push(Object.freeze({ id: sample.id, trackId: track.id, label: sample.label ?? sample.id,
        time: sample.time, value: sample.value, startMs: start(sample.time), durationMs: noteMs,
        frequencyHz: frequency(pitch), volume, instrument }));
    }
    for (const cue of cues) if (visible(cue.time)) events.push(Object.freeze({ id: cue.id, trackId: null,
      label: cue.label, time: cue.time, value: null, startMs: start(cue.time), durationMs: cue.noteMs ?? 140,
      frequencyHz: frequency(cue.midi ?? 72), volume: cue.volume ?? .22, instrument: 'triangle' }));
  }
  events.sort((left, right) => left.startMs - right.startMs);
  const length = events.reduce((end, event) => Math.max(end, event.startMs + event.durationMs), 0);
  return Object.freeze({ events: Object.freeze(events), durationMs: length, timeDomain });
}
