import type {PlanScatterJitter} from '../public/plan-types.js';

export function validScatterJitter(value: unknown): value is PlanScatterJitter {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const {seed, x, y} = value as Partial<PlanScatterJitter>;
  const validAxis = (amount: number | undefined) => amount === undefined || Number.isFinite(amount) && amount >= 0 && amount <= 64;
  return typeof seed === 'number' && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff && validAxis(x) && validAxis(y) &&
    Object.keys(value).every(key => key === 'seed' || key === 'x' || key === 'y');
}

function hash(hashValue: number, id: string): number {
  hashValue = Math.imul(hashValue ^ id.length, 0x01000193);
  for (let i = 0; i < id.length; i++) hashValue = Math.imul(hashValue ^ id.charCodeAt(i), 0x01000193);
  return hashValue;
}

function fraction(hashValue: number): number {
  const first = Math.imul(hashValue ^ hashValue >>> 16, 0x85ebca6b);
  const second = Math.imul(first ^ first >>> 13, 0xc2b2ae35);
  return ((second ^ second >>> 16) >>> 0) / 0x100000000;
}

function distribute(position: number, radius: number, start: number, end: number, sample: number): number {
  const min = Math.max(start, position - radius), max = Math.min(end, position + radius);
  return min + (max - min) * sample;
}

export function prepareScatterJitter(config: PlanScatterJitter | undefined, plot: Readonly<{x:number;y:number;width:number;height:number}>) {
  if (!config || !(config.x || config.y)) return undefined;
  const {x: xRadius = 0, y: yRadius = 0, seed} = config;
  return (seriesId: string, pointId: string, x: number, y: number) => {
    const identity = hash(hash(0x811c9dc5 ^ seed, seriesId), pointId);
    return {
      x: xRadius ? distribute(x, xRadius, plot.x, plot.x + plot.width, fraction(identity)) : x,
      y: yRadius ? distribute(y, yRadius, plot.y, plot.y + plot.height, fraction(identity ^ 0x9e3779b9)) : y,
    };
  };
}
