import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {containsPlanHit, planChart, preparePlanRegionHit, type PlanRadarSpec} from '../../dist/plan.js';

const data: PlanRadarSpec = {
  family:'radar', title:'Signals',
  axes:{x:{type:'category',values:['N','E','S','W'].map(id=>({id}))},y:{type:'linear',domain:[0,100]}},
  series:[
    {id:'intervals',name:'Intervals',mark:'range',data:[
      {id:'seam',x:'N',low:20,high:40},{id:'flat',x:'E',low:53,high:53},
      {id:'outside',x:'S',low:84,high:126},{id:'missing',x:'W',low:null,high:null},
    ]},
    {id:'weights',name:'Weights',mark:'bubble',data:[
      {id:'light',x:'N',y:66,size:4},{id:'zero',x:'E',y:61,size:0},
      {id:'large',x:'W',y:75,size:16},
    ]},
  ],
};
const size = {width:380,height:340};

test('projects intervals across the north seam and keeps original bounds for clipped ranges', () => {
  const result = planChart(data,size);
  assert.equal(result.status,'ok');
  const frame = result.frame, query = preparePlanRegionHit(frame).query;
  const point = frame.observations.find(row=>row.id.pointId==='seam')!;
  assert.equal(point.hit?.type,'sector');
  assert.equal(query(point.x,point.y),point);
  assert.equal(containsPlanHit(point.hit,frame.polarGrid!.cx,frame.polarGrid!.cy),false);
  assert.equal(frame.series[0]!.polarColumns?.find(column=>column.pointId==='flat')?.strokeOnly,true);
  const clipped = frame.observations.find(row=>row.id.pointId==='outside')!;
  assert.equal(clipped.highValue,126);
  assert.equal(clipped.hit?.type,'sector');
  assert.equal(clipped.hit.radius,frame.polarGrid?.radius);
  assert.equal(frame.observations.some(row=>row.id.pointId==='missing'),false);
});

test('lays out positive bubble areas proportionally with exact hit radii', () => {
  const result = planChart({...data,polarBubbleRadii:[2,18]},size);
  assert.equal(result.status,'ok');
  const bubbles = result.frame.series[1]?.circles;
  assert.deepEqual(bubbles?.map(circle=>[circle.pointId,circle.radius]),[['light',9],['large',18]]);
  const point = result.frame.observations.find(row=>row.id.pointId==='large')!;
  assert.equal(point.sizeValue,16);
  assert.equal(preparePlanRegionHit(result.frame).query(point.x+16,point.y),point);
});

test('rejects reversed intervals, mismatched nulls, invalid sizes and radii', () => {
  const [ranges,bubbles] = data.series;
  assert.equal(ranges?.mark,'range');assert.equal(bubbles?.mark,'bubble');
  for (const [low,high] of [[5,2],[null,2],[-1,2]]) {
    assert.equal(planChart({...data,series:[{...ranges,data:[{id:'p',x:'N',low:low!,high:high!}]}]},size).status,'invalid');
  }
  assert.equal(planChart({...data,series:[{...bubbles,data:[{id:'p',x:'N',y:2,size:-1}]}]},size).status,'invalid');
  assert.equal(planChart({...data,polarBubbleRadii:[10,4]},size).status,'invalid');
});
