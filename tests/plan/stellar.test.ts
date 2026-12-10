import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {planChart, preparePlanRegionHit, type PlanStellarSpec} from '../../dist/plan.js';

const series = [
  {type:'bubbles', id:'points', name:'Points', data:[
    {id:'seam', label:'Seam', angle:360, distance:10, size:4, colorValue:0},
    {id:'east', label:'East', angle:90, distance:45, size:100, colorValue:1},
    {id:'outside', label:'Outside', angle:45, distance:90, size:100},
    {id:'zero', label:'Zero', angle:275, distance:10, size:0},
  ]},
  {type:'ring', id:'status', name:'Status', data:[{id:'one', label:'One', value:3}, {id:'two', label:'Two', value:1}]},
] as const;
const data: PlanStellarSpec = {
  family:'stellar', title:'Signals', series, radialDomain:[0,50],
  colorAxis:{type:'continuous',domain:[0,1],stops:[{at:0,color:'#334477'},{at:1,color:'#bbddaa'}],missingColor:'#abcabc'},
  stellarLayout:{centerRatio:.45,holeRatio:.7,centerLabel:'4',bubbleRadii:[2,12]},
};
const size = {width:440,height:390};

test('projects angles, bubble area and an independent center, with exact hit regions', () => {
  const result = planChart(data, size);
  assert.equal(result.status, 'ok');
  if (result.status !== 'ok') return;
  const {frame} = result, [near, far, first, second] = frame.observations;
  assert.deepEqual(frame.stellar?.domain, [0,50]);
  assert.ok(frame.stellar && near && far && first && second);
  assert.ok(Math.abs(near.x - frame.stellar.center.x) < 1e-10);
  assert.ok(near.y < frame.stellar.center.y);
  assert.ok(far.x > frame.stellar.center.x);
  assert.ok(Math.abs(far.y - frame.stellar.center.y) < 1e-10);
  assert.equal(near.color, '#334477');
  assert.equal(far.color, '#BBDDAA');
  assert.equal(first.stellar?.type === 'slice' && first.stellar.share, .75);
  assert.equal(second.value, 1);
  const index = preparePlanRegionHit(frame);
  assert.ok(index);
  for (const point of frame.observations) assert.equal(index.query(point.x, point.y)?.id.pointId, point.id.pointId);
  assert.equal(index.query(frame.stellar.center.x, frame.stellar.center.y), undefined);
  assert.ok(near.hit?.type === 'circle' && far.hit?.type === 'circle' && near.hit.radius < far.hit.radius);
  assert.equal(frame.stellar.center.slices.length, 2);
});

test('keeps the bubble coordinates and color domain after hiding the ring', () => {
  const before = planChart(data, size);
  const after = planChart(data, {...size, hiddenSeriesIds:['status']});
  assert.ok(before.status === 'ok' && after.status === 'ok');
  assert.deepEqual(after.frame.observations, before.frame.observations.slice(0, 2));
  assert.equal(after.frame.stellar?.center.slices.length, 0);
  assert.deepEqual(after.frame.colorAxis, before.frame.colorAxis);
});

test('rejects invalid layers, domains and dimensions and supports an empty ring', () => {
  assert.equal(planChart({...data, series:[...series, {...series[1], id:'second'}]}, size).status, 'invalid');
  assert.equal(planChart({...data, radialDomain:[4,4]}, size).status, 'invalid');
  assert.equal(planChart({...data, stellarLayout:{bubbleRadii:[5,4]}}, size).status, 'invalid');
  assert.equal(planChart({...data, series:[{...series[1], data:[]}]}, size).status, 'empty');
  const single = planChart({...data, series:[{...series[1], data:[{...series[1].data[0],value:Number.MAX_VALUE}]}]}, size);
  assert.ok(single.status === 'ok' && single.frame.stellar?.center.slices[0]?.commands.length);
});
