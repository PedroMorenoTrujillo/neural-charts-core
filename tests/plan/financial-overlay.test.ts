import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {planChart,type PlanFinancialSpec} from '../../src/plan.js';

const series=(id:string)=>({id,name:id,data:[13,17,22,null,31,34,41].map((close,index)=>({
  id:'p'+index,x:index+1,open:close,high:close===null?null:close+2,low:close===null?null:close-2,close,
}))});
const source:PlanFinancialSpec={
  family:'candlestick',title:'Moving averages',axes:{x:{type:'linear'},y:{type:'linear'}},
  series:[series('one'),series('two')],
};
const overlay={id:'average',kind:'sma' as const,name:'Average',sourceSeriesId:'two',period:2};
const options={width:650,height:340};

test('shares the source candle positions without changing candle widths or gaps',()=>{
  const normal=planChart(source,options);
  const result=planChart({...source,financialOverlays:[overlay]},options);
  assert.equal(normal.status,'ok');assert.equal(result.status,'ok');
  assert.deepEqual(result.frame.series.slice(0,2),normal.frame.series);
  const line=result.frame.series[2]!;
  assert.equal(line.id,'average');
  assert.deepEqual(line.commands?.map(command=>command.type),['M','L','M','L']);
  const values=result.frame.observations.filter(item=>item.id.seriesId==='average');
  assert.deepEqual(values.map(item=>item.value),[15,19.5,32.5,37.5]);
  for(const item of values){
    const candle=result.frame.observations.find(row=>row.id.seriesId==='two'&&row.id.pointId===item.id.pointId)!;
    assert.equal(item.x,candle.x);
    assert.equal(item.group?.key,candle.group?.key);
  }
});

test('preserves independent visibility and rejects unknown or conflicting source IDs',()=>{
  const result=planChart({...source,financialOverlays:[overlay]},{...options,hiddenSeriesIds:['two']});
  assert.equal(result.status,'ok');
  assert.equal(result.frame.legend.find(item=>item.id==='average')?.visible,false);
  assert.ok(result.frame.observations.every(item=>item.id.seriesId==='one'));
  for(const bad of [{...overlay,id:'one'},{...overlay,sourceSeriesId:'unknown'}]){
    assert.equal(planChart({...source,financialOverlays:[bad]},options).status,'invalid');
  }
  assert.equal(planChart({...source,family:'heikinashi',financialOverlays:[overlay]},options).status,'invalid');
});

test('moving averages can use a selected OHLC field',()=>{
  const result=planChart({...source,financialOverlays:[{...overlay,index:'high'}]},options);
  assert.equal(result.status,'ok');
  assert.deepEqual(result.frame.observations.filter(item=>item.id.seriesId==='average').map(item=>item.value),
    [17,21.5,34.5,39.5]);
  assert.equal(planChart({...source,financialOverlays:[{...overlay,index:'median' as never}]},options).status,'invalid');
});
