import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {planChart,type PlanMixedWindSpec} from '../../src/plan.js';

const source:PlanMixedWindSpec={
  family:'mixed',title:'Weather',axes:{
    x:{type:'category',values:['a','b','c'].map(id=>({id}))},y:{type:'linear',domain:[0,50]},
    additionalY:[{id:'wind-scale',axis:{type:'linear',domain:[0,40]}}],
  },
  series:[
    {type:'column',id:'rain',name:'Rain',data:[{id:'a',x:'a',y:7},{id:'b',x:'b',y:13},{id:'c',x:'c',y:4}]},
    {type:'windbarb',id:'wind',name:'Wind',yAxis:'wind-scale',data:[
      {id:'a',x:'a',value:30,direction:90},{id:'b',x:'b',value:10,direction:null},{id:'c',x:'c',value:null,direction:30},
    ]},
  ],
};

test('preserves actual wind speed, direction, axis and source IDs in a mixed chart',()=>{
  const result=planChart(source,{width:460,height:300,viewport:{axes:'xy'}});
  assert.equal(result.status,'ok',result.status==='invalid'?JSON.stringify(result.diagnostic):'');
  const [a,b]=result.frame.observations.filter(item=>item.id.seriesId==='wind');
  assert.equal(a?.id.pointId,'a');
  assert.equal(a?.value,30);
  assert.equal(a?.wind?.direction,90);
  assert.equal(a?.valueAxisId,'wind-scale');
  assert.equal(b?.wind?.direction,null);
  const mark=result.frame.series.find(item=>item.id==='wind')!;
  assert.ok(mark.nodeCommands?.length);
  const [origin,tip]=mark.commands!;
  assert.ok(origin?.type==='M'&&tip?.type==='L'&&tip.x>origin.x&&tip.y===origin.y);
  assert.equal(planChart({...source,series:[source.series[0]!,{...source.series[1]!,type:'windbarb',data:[{id:'a',x:'a',value:1,direction:360}]}]},{width:460,height:300}).status,'invalid');
});
