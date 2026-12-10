import {expect, it} from 'vitest';
import {planCartesianChart} from '../../src/cartesian.js';
import {planChart,type PlanOptions,type PlanSpec} from '../../src/plan.js';
import {normalizeColumn} from '../../src/column/normalize.js';
import {validateColumn} from '../../src/column/validate.js';
import {pickColumn,projectColumn} from '../../src/column/geometry.js';
import {readColumnPlacement} from '../../src/column/placement.js';

const dimensions={width:400,height:280};
const source={family:'column',title:'Fixed column slots',axes:{x:{type:'category',values:[{id:'one'},{id:'two'}]},y:{type:'linear',domain:[-10,10],nice:false}},series:[
  {id:'a',name:'A',data:[{id:'a1',x:'one',y:8},{id:'a2',x:'two',y:-6}]},
  {id:'b',name:'B',data:[{id:'b1',x:'one',y:4},{id:'b2',x:'two',y:-3}]},
]} as const satisfies PlanSpec;

function render(spec:PlanSpec=source,options:PlanOptions=dimensions){
  const result=planChart(spec, options);
  if(result.status==='invalid')throw Error(JSON.stringify(result));
  return result.frame;
}

it('overlays columns around a shared category center and keeps the Cartesian entry equivalent',()=>{
  const opts={...dimensions,columnPlacement:{grouping:'overlay',series:[{id:'a',width:50},{id:'b',width:20}]}} as const;
  const frame=render(source,opts), [a,b]=frame.series;
  expect(a?.bars?.[0]?.width).toBe(50);
  expect(b?.bars?.[0]?.width).toBe(20);
  expect(a!.bars![0]!.x+25).toBeCloseTo(b!.bars![0]!.x+10,13);
  expect(frame.labels[0]?.x).toBeCloseTo(b!.bars![0]!.x+10,13);
  expect(frame.observations.map(p=>[p.id.pointId,p.value])).toEqual([['a1',8],['a2',-6],['b1',4],['b2',-3]]);
  expect(planCartesianChart(source,opts)).toEqual({status:'ok',frame});
});

it('offsets and clips the bar thickness in its own band after category zoom',()=>{
  const options={...dimensions,viewport:{axes:'x',value:{x:{firstId:'two',lastId:'two'}}},columnPlacement:{grouping:'overlay',series:[{id:'a',width:40,offset:-.12},{id:'b',width:150,offset:.5}]}} as const;
  const frame=render({...source,orientation:'horizontal'},options);
  expect(frame.family).toBe('bar');
  const [a,b]=frame.series.map(s=>s.bars![0]!);
  expect(a!.pointId).toBe('a2');
  expect(b!.pointId).toBe('b2');
  expect(a!.height).toBe(40);
  expect(b!.height).toBe(150);
  expect(a!.y+a!.height/2).toBeLessThan(b!.y+b!.height/2);
  expect(a!.x+a!.width).toBeCloseTo(b!.x+b!.width,13);
  expect(a!.y).toBeGreaterThanOrEqual(14);
  expect(b!.y+b!.height).toBeLessThanOrEqual(266);
});

it('selects the topmost overlapping bar and the wider mark in its exposed region',()=>{
  const checked=validateColumn(source),placement=readColumnPlacement({grouping:'overlay',series:[{id:'a',width:50},{id:'b',width:18}]},['a','b']);
  if(checked.status==='invalid'||placement.status==='invalid')throw Error('Invalid test input');
  const projected=projectColumn(normalizeColumn(checked.value),{hiddenSeriesIds:[]},{x:0,y:0,width:400,height:280},[-10,10],undefined,undefined,placement.value);
  if(projected.status==='invalid')throw Error(JSON.stringify(projected));
  const a=projected.value.rows[0]![0]!,b=projected.value.rows[1]![0]!;
  expect(pickColumn(projected.value,b.x+b.width/2,b.y+b.height/2)?.point.id).toBe('b1');
  expect(pickColumn(projected.value,a.x+2,b.y+b.height/2)?.point.id).toBe('a1');
});

it('places mixed columns from multiple scales together, including negative values',()=>{
  const mixed:PlanSpec={family:'mixed',title:'Dual fixed columns',axes:{...source.axes,secondaryY:{type:'linear',domain:[-100,100],nice:false}},series:[
    {...source.series[0],type:'column'},
    {...source.series[1],type:'column',yAxis:'secondary',data:[{id:'b1',x:'one',y:20},{id:'b2',x:'two',y:-80}]},
  ]};
  const frame=render(mixed,{...dimensions,columnPlacement:{grouping:'overlay',series:[{id:'a',width:40},{id:'b',width:20}]}});
  const [a,b]=frame.series;
  expect(a?.bars?.map(r=>r.width)).toEqual([40,40]);
  expect(b?.bars?.map(r=>r.width)).toEqual([20,20]);
  for(let i=0;i<2;i++)expect(a!.bars![i]!.x+20).toBeCloseTo(b!.bars![i]!.x+10,13);
  expect(frame.observations.find(point=>point.id.pointId==='b2')).toMatchObject({value:-80,valueAxis:'secondary'});
});

it('keeps existing stacking and validates incompatible or malformed column placement',()=>{
  const base=render(),explicit=render(source,{...dimensions,columnPlacement:{grouping:'grouped'}});
  expect(explicit.series.map(s=>s.bars?.map(r=>r.width))).toEqual(base.series.map(s=>s.bars?.map(r=>r.width)));
  expect(render(source,{...dimensions,stacking:'sum'}).series).toHaveLength(2);
  expect(planChart(source,{...dimensions,stacking:'sum',columnPlacement:{grouping:'overlay'}})).toMatchObject({status:'invalid',diagnostic:{reason:'COLUMN_PLACEMENT_REQUIRES_UNSTACKED_COLUMNS'}});
  for(const series of [[{id:'unknown'}],[{id:'a'},{id:'a'}],[{id:'a',width:0}],[{id:'a',offset:.51}]] as const){
    expect(planChart(source,{...dimensions,columnPlacement:{series}}).status).toBe('invalid');
  }
});

it('projects horizontal intervals with shared IDs, clipped limits and orientation-aware references',()=>{
  const {axes}=source;
  const spec={family:'columnrange',title:'Observed intervals',axes,orientation:'horizontal',series:[{id:'p',name:'Bounds',data:[
    {id:'present',x:'one',low:-7,high:6},{id:'empty',x:'two',low:3,high:3},
  ]}]} as const satisfies PlanSpec;
  const options={...dimensions,viewport:{axes:'y',value:{y:[-4,9]}},references:[{id:'zero',axis:'y',value:0}]} as const;
  const frame=render(spec,options);
  expect(frame.columnRangeOrientation).toBe('horizontal');
  expect(frame.viewport?.plot).toEqual({x:16,y:14,width:368,height:252});
  expect(frame.yLabels?.map(label=>label.id)).toEqual(['one','two']);
  expect(frame.labels[0]?.x).toBeLessThan(frame.labels.at(-1)!.x);
  expect(frame.observations[0]).toMatchObject({id:{pointId:'present'},lowValue:-7,highValue:6,value:-.5});
  const bar=frame.series[0]!.bars![0]!;
  expect(bar.x).toBeCloseTo(16,12);
  expect(bar.width).toBeCloseTo(368*10/13,12);
  expect(bar.y+bar.height/2).toBeCloseTo(frame.yLabels![0]!.y,12);
  const reference=frame.references?.find(mark=>mark.id==='zero');
  if(reference?.status!=='visible')throw Error('Missing transformed reference');
  expect(reference.line.x1).toBeCloseTo(reference.line.x2,12);
  expect(reference.line.y1).not.toBe(reference.line.y2);
  expect(frame.series[0]!.commands?.map(command=>command.type)).toEqual(['M','L']);
  const reversed=render({...spec,axes:{...axes,y:{...axes.y,reversed:true}}},options);
  expect(reversed.labels[0]?.x).toBeGreaterThan(reversed.labels.at(-1)!.x);
  expect(reversed.observations[0]).toMatchObject({lowValue:-7,highValue:6});
  expect(render({...spec,orientation:'vertical'}).columnRangeOrientation).toBeUndefined();
});
