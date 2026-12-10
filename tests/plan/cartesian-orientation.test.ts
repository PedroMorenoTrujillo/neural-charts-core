import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {planChart, type PlanOptions} from '../../dist/plan.js';
import {planCartesianChart} from '../../dist/cartesian.js';

const axes = {x:{type:'linear',domain:[0,8]},y:{type:'linear',domain:[0,12]}} as const;
const series = [{id:'a',name:'A',data:[{id:'p',x:1,y:3},{id:'q',x:3,y:9},{id:'r',x:7,y:6}]}] as const;
const options: PlanOptions = {
  width:450,height:290,
  viewport:{axes:'xy',value:{x:[0,6],y:[0,12]}},
  references:[{id:'x-mid',axis:'x',value:1},{id:'y-mid',axis:'y',value:6}],
  referenceBands:[{id:'range',axis:'x',from:1,to:3}],
  includeContinuousPlot:true,
};

test('exchanges physical coordinates while keeping domains and original values', () => {
  const data = {family:'spline',title:'Inverse',axes,series} as const;
  const baseline = planChart(data, {...options,width:options.height,height:options.width});
  const horizontal = planChart(data, {...options,transposeCartesian:true});
  assert.ok(baseline.status === 'ok' && horizontal.status === 'ok');
  const {frame} = horizontal, before = baseline.frame;
  assert.equal(frame.cartesianOrientation, 'horizontal');
  assert.deepEqual([frame.width,frame.height], [450,290]);
  assert.equal(frame.observations[0]!.x, 450 - before.observations[0]!.y);
  assert.equal(frame.observations[0]!.y, before.observations[0]!.x);
  assert.deepEqual(frame.observations.map(p=>[p.id,p.value]), before.observations.map(p=>[p.id,p.value]));
  assert.deepEqual(frame.viewport?.displayed, before.viewport?.displayed);
  assert.deepEqual(frame.continuousPlot?.x, before.continuousPlot?.x);
  const ref = frame.references?.[0];
  assert.ok(ref?.status === 'visible' && ref.line.y1 === ref.line.y2);
  const band = frame.referenceBands?.[0];
  assert.ok(band?.status === 'visible' && band.box.width > band.box.height);
  assert.ok(frame.yLabels?.every(tick=>tick.type === 'number'));
  assert.deepEqual(planCartesianChart(data,{...options,transposeCartesian:true}), horizontal);
});

test('keeps filled and stacked areas and rejects unrelated families', () => {
  for (const family of ['area','areaspline'] as const) {
    const data = {family,title:'Inverse area',axes,series};
    const result = planChart(data,{...options,transposeCartesian:true,stacking:'sum'});
    assert.ok(result.status === 'ok' && result.frame.series[0]?.areaCommands?.some(command=>command.type==='Z'));
    assert.equal(result.frame.cartesianOrientation,'horizontal');
  }
  const unsupported = planChart({family:'pie',title:'Pie',data:[{id:'a',label:'A',value:1}]},{...options,transposeCartesian:true});
  assert.equal(unsupported.status,'invalid');
});

test('transposes mixed columns, lines and secondary ticks without changing scale identities', () => {
  const data = {
    family:'mixed',title:'Recorded and projected',
    axes:{x:{type:'category',values:[{id:'a'},{id:'b'}]},y:{type:'linear'},
      secondaryY:{type:'linear',domain:[0,1]}},
    series:[
      {id:'columns',type:'column',name:'Measured',data:[{id:'a',x:'a',y:42},{id:'b',x:'b',y:24}]},
      {id:'ratio',type:'line',name:'Ratio',yAxis:'secondary',data:[{id:'a',x:'a',y:.2},{id:'b',x:'b',y:.4}]},
    ],
  } as const;
  const baseline=planChart(data,{width:290,height:450});
  const horizontal=planChart(data,{width:450,height:290,transposeCartesian:true});
  assert.ok(baseline.status==='ok'&&horizontal.status==='ok');
  const {frame}=horizontal, before=baseline.frame;
  const bar=before.series[0]!.bars![0]!, turned=frame.series[0]!.bars![0]!;
  assert.deepEqual([turned.x,turned.y,turned.width,turned.height],[450-bar.y-bar.height,bar.x,bar.height,bar.width]);
  assert.deepEqual(frame.secondaryGrid?.map(tick=>tick.y),before.secondaryGrid?.map(tick=>450-tick.y));
  assert.equal(frame.observations.find(point=>point.id.seriesId==='ratio')?.valueAxis,'secondary');
});

test('transposes range outlines and keeps paired source endpoints', () => {
  const data={family:'areasplinerange',title:'Original range',axes,series:[
    {id:'band',name:'Band',data:[{id:'p',x:1,low:3,high:7},{id:'q',x:3,low:4,high:9},{id:'r',x:6,low:4,high:8}]},
  ]} as const;
  const plan=planChart(data,{width:450,height:290,transposeCartesian:true});
  assert.equal(plan.status,'ok');
  assert.ok(plan.frame.series[0]?.areaCommands?.some(command=>command.type==='Z'));
  assert.deepEqual(plan.frame.observations.map(point=>[point.lowValue,point.highValue]),[[3,7],[4,9],[4,8]]);
});
