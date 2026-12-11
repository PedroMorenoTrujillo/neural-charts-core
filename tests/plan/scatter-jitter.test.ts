import {expect, it} from 'vitest';
import {planChart} from '../../src/plan.js';
import type {PlanOptions, PlanScatterSpec} from '../../src/plan.js';

const dimensions = {width: 480, height: 320};
const axis = {type:'linear', domain:[1, 100], nice:false} as const;
const series = [{id:'s', name:'Readings', data:[
  {id:'a', x:30, y:30}, {id:'b', x:30, y:30}, {id:'gap', x:40, y:null},
  {id:'c', x:47, y:47}, {id:'edge', x:1, y:1}, {id:'outside', x:0.1, y:50},
]}] as const;
const source: PlanScatterSpec = {family:'scatter', title:'Readings', axes:{x:axis, y:axis}, series};
const jitter = {seed: 23, x: 10, y: 7};

function render(spec: PlanScatterSpec, options: PlanOptions = dimensions) {
  const result = planChart(spec, options);
  if (result.status !== 'ok') throw Error(JSON.stringify(result));
  return result.frame;
}

const positions = (frame: ReturnType<typeof render>) => new Map(frame.observations.map(p => [p.id.pointId, {x:p.x, y:p.y}]));

it('keeps stable markers by ID, raw observations and trajectory breaks', () => {
  const original = render(source), frame = render({...source, jitter, connectPoints:true});
  const moved = positions(frame), initial = positions(original);
  expect(moved.get('a')).not.toEqual(moved.get('b'));
  expect(positions(render({...source, jitter, series:[{...series[0], data:[...series[0].data].reverse()}]}))).toEqual(moved);
  expect(positions(render({...source, jitter:{...jitter, seed:24}})).get('a')).not.toEqual(moved.get('a'));
  expect(positions(render({...source, jitter:{seed:0}}))).toEqual(initial);
  expect(frame.observations.map(p => [p.id.pointId, p.xValue, p.value])).toEqual(original.observations.map(p => [p.id.pointId, p.xValue, p.value]));
  for (const point of frame.observations) {
    expect(Math.abs(initial.get(point.id.pointId)!.x - point.x)).toBeLessThanOrEqual(10);
    expect(Math.abs(initial.get(point.id.pointId)!.y - point.y)).toBeLessThanOrEqual(7);
    expect(point.hit).toMatchObject({type:'circle', cx:point.x, cy:point.y});
  }
  expect(frame.series[0]!.commands).toEqual([
    {type:'M', ...moved.get('a')}, {type:'L', ...moved.get('b')},
    {type:'M', ...moved.get('c')}, {type:'L', ...moved.get('edge')},
  ]);
});

it('keeps visual displacement stable inside zoom and supports reversed logarithmic axes', () => {
  for (const scales of [undefined, {x:{type:'log' as const},y:{type:'log' as const}}]) {
    const reversed = {...source, axes:{x:{...axis, reversed:true}, y:{...axis, reversed:true}}};
    const full = render(reversed, {...dimensions, ...(scales ? {scales} : {})});
    const fullJitter = render({...reversed, jitter}, {...dimensions, ...(scales ? {scales} : {})});
    expect(positions(fullJitter).get('edge')!.x).toBeLessThanOrEqual(432);
    expect(positions(fullJitter).get('edge')!.y).toBeGreaterThanOrEqual(48);
    const viewport = {axes:'xy', value:{x:[10,60],y:[10,60]}} as const;
    const options = {...dimensions, viewport, ...(scales ? {scales} : {})};
    const zoomed = render(reversed, options), zoomedJitter = render({...reversed, jitter}, options);
    expect([...positions(zoomedJitter).keys()]).toEqual(['a','b','c']);
    for (const key of ['a','b','c']) {
      const old = positions(full).get(key)!, moved = positions(fullJitter).get(key)!;
      const oldZoom = positions(zoomed).get(key)!, movedZoom = positions(zoomedJitter).get(key)!;
      expect(moved.x - old.x).toBeCloseTo(movedZoom.x - oldZoom.x, 10);
      expect(moved.y - old.y).toBeCloseTo(movedZoom.y - oldZoom.y, 10);
    }
  }
});

it('rejects malformed or unbounded jitter', () => {
  for (const value of [null, [], {x:4}, {seed:0.1}, {seed:-1}, {seed:0x100000000}, {seed:0,x:65}, {seed:0,y:-1}, {seed:0,z:4}]) {
    expect(planChart({...source,jitter:value as PlanScatterSpec['jitter']}, dimensions)).toMatchObject({
      status:'invalid', diagnostic:{reason:'BAD_SCATTER_JITTER'},
    });
  }
});
