import {expect, it} from 'vitest';
import {planChart, type PlanGaugeCompositionSpec, type PlanOptions} from '../../src/plan.js';

const dimensions = {width:420, height:320};
const readings = [
  {id:'kmh', label:'Speed', value:50, domain:[0,100], unit:'km/h', target:{value:75}},
  {id:'mph', label:'Imperial', value:0, domain:[0,80], unit:'mph'},
  {id:'temperature', label:'Temperature', value:null, domain:[-40,40], unit:'°C', target:{value:45}},
] as const;
const source:PlanGaugeCompositionSpec={family:'gauge',title:'Independent gauge readings',readings};

function render(spec:PlanGaugeCompositionSpec=source, options:PlanOptions=dimensions) {
  const result=planChart(spec, options);
  if(result.status==='invalid'||!result.frame.gaugeComposition)throw Error(JSON.stringify(result));
  return {frame:result.frame,gauge:result.frame.gaugeComposition};
}

it('draws needles with independent scales and a common center',()=>{
  const options={...dimensions,circular:{gaugeStyle:'needle',gaugeReadings:[{id:'kmh',tickCount:5,radiusRatio:.9},{id:'mph',tickCount:0,radiusRatio:.65}]}} as const;
  const {frame,gauge}=render(source,options);
  expect(gauge.style).toBe('needle');
  const [speed,imperial,temperature]=gauge.readings;
  expect(speed?.angle).toBeCloseTo(2*Math.PI,13);
  expect(imperial?.angle).toBeCloseTo(1.5*Math.PI,13);
  expect(temperature).toMatchObject({state:'missing',angle:null,targetOutside:true});
  expect(speed?.ticks.some(tick=>tick.value===100)).toBe(true);
  expect(imperial?.ticks).toEqual([]);
  expect(temperature?.ticks.some(tick=>tick.value<0)).toBe(true);
  expect(frame.series.some(s=>s.id==='gauge:target:temperature')).toBe(false);
  expect(frame.series.some(s=>s.id==='gauge:target:kmh')).toBe(true);
  expect(frame.series.find(s=>s.id==='gauge:hub')?.circles?.[0]).toMatchObject({cx:gauge.cx,cy:gauge.cy});
  expect(frame.observations.map(p=>[p.id.seriesId,p.value])).toEqual([['kmh',50],['mph',0]]);
  expect(frame.observations[0]!.y).toBeCloseTo(gauge.cy-gauge.radius*.9,13);
  const hidden=render(source,{...options,hiddenSeriesIds:['mph']});
  expect(hidden.gauge.radius).toBe(gauge.radius);
  expect(hidden.frame.series.some(s=>s.id==='mph')).toBe(false);
  expect(hidden.gauge.readings[1]).toMatchObject({hidden:true,value:0});
});

it('draws concentric independent tracks, configurable round caps and full ring above maximum',()=>{
  const input={...source,preset:'ring' as const,readings:[{...readings[0],value:50},{...readings[1],value:100},{...readings[2],value:-50}]};
  const {frame,gauge}=render(input,{...dimensions,circular:{startAngle:300,endAngle:660,gaugeReadings:[
    {id:'kmh',thickness:.5,ends:'round',trackColor:'#abc',targetColor:'#110033'},
    {id:'mph',thickness:1,ends:'round'},{id:'temperature',thickness:.5},
  ]}});
  expect(gauge.style).toBe('solid');
  expect(gauge.readings.map(r=>r.state)).toEqual(['within','over','under']);
  expect(frame.observations.map(p=>p.value)).toEqual([50,100,-50]);
  const speed=frame.series.find(s=>s.id==='kmh')!;
  expect(speed.circles).toHaveLength(2);
  expect(speed.circles?.every(c=>c.pointId==='value')).toBe(true);
  const imperial=frame.series.find(s=>s.id==='mph')!;
  expect(imperial.circles).toBeUndefined();
  expect(imperial.commands?.filter(command=>command.type==='A')).toHaveLength(4);
  expect(frame.series.some(s=>s.id==='temperature')).toBe(false);
  const outer=frame.observations[0]!.hit,inner=frame.observations[1]!.hit;
  if(outer?.type!=='sector'||inner?.type!=='sector')throw Error('Missing radial geometry');
  expect(inner.radius).toBeLessThan(outer.innerRadius);
  expect(frame.series.find(s=>s.id==='gauge:target:kmh')?.color).toBe('#110033');
  expect(frame.series.find(s=>s.id==='gauge:track:kmh')?.color).toBe('#abc');
});

it('keeps missing readings in the frame and validates IDs, domains and style bounds',()=>{
  const {frame,gauge}=render({...source,readings:[readings[2]]});
  expect(frame.observations).toEqual([]);
  expect(gauge.readings[0]).toMatchObject({value:null,state:'missing'});
  for(const readings of [[],[source.readings[0],source.readings[0]],[{...source.readings[0],id:'gauge:hub'}],
    [{...source.readings[0],domain:[1,1]}],[{...source.readings[0],target:{value:'not-a-number'}}]]){
    expect(planChart({...source,readings} as PlanGaugeCompositionSpec,dimensions).status).toBe('invalid');
  }
  for(const style of [{id:'missing'},{id:'kmh',thickness:1.1},{id:'kmh',radiusRatio:.19},{id:'kmh',tickCount:1},
    {id:'kmh',ends:'bad'},{id:'kmh',trackColor:'url(https://example.com)'}]){
    expect(planChart(source,{...dimensions,circular:{gaugeReadings:[style]}} as PlanOptions).status).toBe('invalid');
  }
  expect(planChart({family:'gauge',title:'Scalar',value:7,domain:[0,10]},dimensions).status).toBe('ok');
});
