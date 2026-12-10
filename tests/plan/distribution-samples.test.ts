import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {planChart,type PlanBellcurveSpec,type PlanHistogramSpec} from '../../dist/plan.js';

const size={width:500,height:300};
const samples=[4,9,7,9,11,19];
const sampleSeries={name:'Measurements',color:'#86315a'};
const histogram:PlanHistogramSpec={family:'histogram',title:'Histogram',samples,binCount:3,sampleSeries};
const bell:PlanBellcurveSpec={family:'bellcurve',title:'Density',samples,standardDeviations:1,sampleSeries};

test('aligns source measurements to their histogram bins and keeps independent visibility',()=>{
  const result=planChart(histogram,size);
  assert.equal(result.status,'ok');
  const {frame}=result;
  assert.equal(frame.distribution?.sampleCount,6);
  assert.deepEqual(frame.legend.map(item=>item.id),['distribution','samples']);
  const bars=frame.series[0]!.bars!,marks=frame.series[1]!.circles!;
  const bounds=[bars[0]!.x,bars.at(-1)!.x+bars.at(-1)!.width];
  assert.deepEqual(marks.map(mark=>Math.round(mark.cx)),samples.map(value=>Math.round(bounds[0]!+(value-4)/15*(bounds[1]!-bounds[0]!))));
  assert.equal(marks[1]!.cx,marks[3]!.cx);
  assert.notEqual(marks[1]!.cy,marks[3]!.cy);
  const hidden=planChart(histogram,{...size,hiddenSeriesIds:['distribution']});
  assert.equal(hidden.status,'ok');
  assert.deepEqual(hidden.frame.observations.map(mark=>mark.value),samples);
  assert.deepEqual(hidden.frame.series[0]!.circles,marks);
  assert.equal(planChart(histogram,{...size,hiddenSeriesIds:['distribution','samples']}).status,'empty');
  assert.equal(planChart(histogram,{...size,hiddenSeriesIds:['unknown']}).status,'invalid');
});

test('keeps observations outside the modeled bell interval and shows constant distributions',()=>{
  const result=planChart(bell,size);
  assert.equal(result.status,'ok');
  const observed=result.frame.observations.filter(item=>item.id.seriesId==='samples');
  assert.deepEqual(observed.map(item=>item.value),samples);
  assert.equal(observed[0]!.x,16);
  assert.equal(observed.at(-1)!.x,size.width-16);
  assert.deepEqual(observed.map(item=>item.yValue),[1,2,3,4,5,6]);
  const constant=planChart({...bell,samples:[9,9,9]},size);
  assert.equal(constant.status,'ok');
  assert.deepEqual(constant.frame.observations.map(item=>item.value),[9,9,9]);
  assert.equal(new Set(constant.frame.observations.map(item=>item.x)).size,1);
});
