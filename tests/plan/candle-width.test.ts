import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {planChart,type PlanFinancialSpec} from '../../dist/plan.js';

const dates=[1,10,20,30] as const;
const volumes=[0,25,100,null] as const;
const series=(id:string)=>({id,name:id,data:dates.map((x,index)=>({
  id:'s'+index,x,open:12,high:19,low:10,close:16,volume:volumes[index]!,
}))});
const data:PlanFinancialSpec={
  family:'candlestick',title:'Body width',axes:{x:{type:'linear'},y:{type:'linear'}},
  series:[series('one'),series('two')],
};
const size={width:720,height:340};

test('caps requested width to the session group and separates series', () => {
  const normal=planChart({...data,candleWidth:30,maxCandleWidth:19},size);
  const dense=planChart({...data,candleWidth:100}, {width:156,height:340});
  assert.equal(normal.status,'ok');assert.equal(dense.status,'ok');
  assert.ok(normal.frame.series[0]!.bars!.every(bar=>Math.abs(bar.width-19)<1e-8));
  for (const [index,bar] of dense.frame.series[0]!.bars!.entries()) {
    const next=dense.frame.series[1]!.bars![index]!;
    assert.ok(bar.x+bar.width<next.x);
    const following=dense.frame.series[0]!.bars![index+1];
    if(following) assert.ok(next.x+next.width<following.x);
  }
});

test('scales widths by original volume, with a visible zero and an automatic missing width', () => {
  const result=planChart({...data,candleWidth:20,candleWidthBy:'volume'},size);
  assert.equal(result.status,'ok');
  assert.deepEqual(result.frame.series[0]!.bars!.map(bar=>bar.width),[1,5,20,20]);
  assert.deepEqual(result.frame.observations.filter(point=>point.id.seriesId==='one').map(point=>point.financial?.volume),volumes);
  assert.equal(planChart({...data,candleWidth:0},size).status,'invalid');
  assert.equal(planChart({...data,family:'sma',candleWidth:14},size).status,'invalid');
});
