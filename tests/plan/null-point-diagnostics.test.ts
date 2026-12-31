import {expect, it} from 'vitest';
import {planChart, type PlanSpec} from '../../src/plan.js';

const axis = {type:'linear', domain:[1, 100]} as const;
const dimensions = {width:480, height:320};
for (const family of ['scatter', 'bubble', 'radar'] as const) {
  const radar = family === 'radar';
  const x = radar ? {type:'category', values:['a','b','c'].map(id=>({id}))} : axis;
  const make = (point:unknown) => ({
    family, title:'Points', axes:{x, y:radar ? {...axis, domain:[0,100]} : axis}, series:[{id:'s', name:'S', data:[point]}],
  }) as PlanSpec;
  for (const log of radar ? [false] : [false,true]) {
    const options = log ? {...dimensions, scales:{x:{type:'log' as const}}} : dimensions;
    it(family + (log ? ' log' : '') + ' diagnoses a null record without rejecting a nullable measurement', () => {
      const result = planChart(make(null), options);
      expect(result).toMatchObject({status:'invalid', diagnostic:{
        code:'INVALID_CONFIG', reason:radar ? 'BAD_RADAR_POINT' : 'BAD_SPEC',
        path:radar ? 'series[0]' : 'series.data',
      }});
      const point = {id:'p', x:radar ? 'a' : 10, y:null, ...(family === 'bubble' ? {z:3} : {})};
      expect(planChart(make(point), options).status).not.toBe('invalid');
    });
  }
}
