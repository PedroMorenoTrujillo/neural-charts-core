import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {groupFinancialScalarForWindow,type FinancialScalarGroupingRule} from '../../src/financial.js';

const data=[
  {id:'zero',x:0,value:0},
  {id:'a',x:1000,value:11},
  {id:'gap',x:2000,value:null},
  {id:'b',x:3000,value:19},
  {id:'later',x:65_000,value:null},
  {id:'last',x:125_000,value:99},
] as const;
const grouping={window:[1000,120000],width:80,unit:'minute'} as const;

test('aggregates an inclusive range by typed rules and preserves known and unknown contributors',()=>{
  const expected:Readonly<Record<FinancialScalarGroupingRule,number>>={first:11,last:19,minimum:11,maximum:19,sum:30,mean:15};
  for(const [rule,wanted] of Object.entries(expected)){
    const result=groupFinancialScalarForWindow(data,{...grouping,rule:rule as FinancialScalarGroupingRule});
    assert.deepEqual(result.visibleDomain,[1000,65_000]);
    assert.deepEqual(result.buckets,[
      {point:{id:'bucket:0',x:0,value:wanted},sourceIds:['a','gap','b']},
      {point:{id:'bucket:60000',x:60_000,value:null},sourceIds:['later']},
    ]);
  }
});

test('uses fixed bucket origins, adapts to width and keeps IDs when no aggregation is selected',()=>{
  const shifted=groupFinancialScalarForWindow(data,{...grouping,origin:30_000,rule:'sum'});
  assert.deepEqual(shifted.buckets.map(bucket=>bucket.point.x),[-30_000,30_000]);
  const ungrouped=groupFinancialScalarForWindow(data,{window:[0,125_000],width:500,rule:'sum'});
  assert.equal(ungrouped.unit,null);
  assert.deepEqual(ungrouped.buckets.map(bucket=>bucket.point),data);
  const compact=groupFinancialScalarForWindow(data,{window:[0,125_000],width:16,rule:'mean'});
  assert.equal(compact.unit,'hour');
  assert.equal(compact.buckets[0]!.point.value,32.25);
  assert.deepEqual(groupFinancialScalarForWindow(data,{window:[7000,8000],width:16,rule:'mean'}).buckets,[]);
  assert.throws(()=>groupFinancialScalarForWindow(data,{...grouping,unit:'month',origin:30_000,rule:'sum'}),/origin/);
  assert.throws(()=>groupFinancialScalarForWindow([...data].reverse(),{...grouping,rule:'sum'}),/ordered/);
  assert.throws(()=>groupFinancialScalarForWindow([...data,{id:'a',x:130_000,value:1}],{...grouping,rule:'sum'}),/unique/);
});

test('retains precision in cancellations and rejects unrepresentable sums',()=>{
  const values=(numbers:number[])=>numbers.map((value,x)=>({id:String(x),x,value}));
  const options={...grouping,window:[0,5000] as const};
  assert.equal(groupFinancialScalarForWindow(values([1e16,1,-1e16]),{...options,rule:'sum'}).buckets[0]!.point.value,1);
  assert.equal(groupFinancialScalarForWindow(values([Number.MAX_VALUE,Number.MAX_VALUE]),{...options,rule:'mean'}).buckets[0]!.point.value,Number.MAX_VALUE);
  assert.throws(()=>groupFinancialScalarForWindow(values([Number.MAX_VALUE,Number.MAX_VALUE]),{...options,rule:'sum'}),/overflow/);
});
