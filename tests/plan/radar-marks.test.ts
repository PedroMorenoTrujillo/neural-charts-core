import {describe, expect, it} from 'vitest';
import {hitTestPlanRegion, planChart, type PlanOptions, type PlanRadarSpec} from '../../src/plan.js';

const axes = {
  x: {type: 'category', values: [{id:'a', label:'North'}, {id:'b'}, {id:'c'}, {id:'d'}]},
  y: {type: 'linear', domain: [0,20]},
} as const;
const radar = {
  family: 'radar', title: 'Mixed polar', axes, polarGrid:'circle', gapRatio:.2,
  series:[
    {id:'planned', name:'Planned', mark:'column', data:[{id:'p-a', x:'a', y:18}, {id:'p-b', x:'b', y:0}]},
    {id:'actual', name:'Actual', mark:'column', data:[{id:'a-a', x:'a', y:11}, {id:'a-d', x:'d', y:10}]},
    {id:'range', name:'Range', mark:'area', data:[{id:'r-a', x:'a', y:3}, {id:'r-b', x:'b', y:4}, {id:'r-c', x:'c', y:5}, {id:'r-d', x:'d', y:6}]},
    {id:'line', name:'Line', mark:'line', data:[{id:'l-a', x:'a', y:7}, {id:'l-b', x:'b', y:null}, {id:'l-c', x:'c', y:5}, {id:'l-d', x:'d', y:8}]},
    {id:'scatter', name:'Scatter', mark:'scatter', data:[{id:'s-b', x:'b', y:9}, {id:'s-c', x:'c', y:22}]},
  ],
} as const satisfies PlanRadarSpec;
const options: PlanOptions = {width:540,height:420};
function frameOf(spec: PlanRadarSpec = radar, overrides: Partial<PlanOptions> = {}) {
  const result = planChart(spec, {...options,...overrides});
  if (result.status === 'invalid') throw Error(JSON.stringify(result.diagnostic));
  return result.frame;
}

describe('common radial marks', () => {
  it('projects independent marks and preserves source groups and visibility', () => {
    const frame = frameOf();
    expect(frame.series.map(s=>s.polarMark)).toEqual(['column','column','area','line','scatter']);
    expect(frame.polarGrid?.rings.every(ring=>!ring.commands)).toBe(true);
    expect(frame.series[0]?.polarColumns?.map(column=>column.pointId)).toEqual(['p-a']);
    expect(frame.series[2]?.areaCommands?.at(-1)?.type).toBe('Z');
    expect(frame.series[3]?.areaCommands).toBeUndefined();
    expect(frame.series[3]?.commands?.map(command=>command.type)).toEqual(['M','L','M','L']);
    expect(frame.series[4]?.circles?.map(circle=>circle.pointId)).toEqual(['s-b']);
    expect(frame.observations.filter(o=>o.group?.label==='North')).toHaveLength(4);
    expect(frame.observations.find(o=>o.id.pointId==='p-b')?.value).toBe(0);
    expect(frame.observations.some(o=>o.id.pointId==='l-b' || o.id.pointId==='s-c')).toBe(false);
  });

  it('hits each rendered wedge on its actual side and preserves geometry when peers hide', () => {
    const frame = frameOf();
    const columnPoints = frame.observations.filter(o=>['p-a','a-a','a-d'].includes(o.id.pointId));
    expect(columnPoints).toHaveLength(3);
    for (const point of columnPoints) {
      expect(point.hit?.type).toBe('sector');
      expect(hitTestPlanRegion(frame,point.x,point.y)?.id).toEqual(point.id);
    }
    const [planned, actual] = columnPoints;
    expect(planned!.x).toBeLessThan(frame.polarGrid!.cx);
    expect(actual!.x).toBeGreaterThan(frame.polarGrid!.cx);
    const hidden = frameOf(radar,{hiddenSeriesIds:['planned']});
    expect(hidden.observations.find(o=>o.id.pointId==='a-a')?.hit).toEqual(actual!.hit);
    expect(hidden.legend.find(item=>item.id==='planned')?.visible).toBe(false);
  });

  it('keeps unstyled radar closed and rejects unknown mark, ring or spacing values', () => {
    const {mark:_mark,...legacy} = radar.series[2];
    const result = frameOf({family:'radar',title:'Legacy',axes,series:[legacy]});
    expect(result.series[0]?.polarMark).toBeUndefined();
    expect(result.series[0]?.areaCommands?.at(-1)?.type).toBe('Z');
    expect(result.polarGrid?.rings[0]?.commands).toBeDefined();
    expect(result.observations[0]?.group).toBeUndefined();
    for (const input of [{...radar,gapRatio:1},{...radar,polarGrid:'square'},{...radar,series:[{...radar.series[0],mark:'star'}]}]) {
      expect(planChart(input as PlanRadarSpec,options).status).toBe('invalid');
    }
  });
});
