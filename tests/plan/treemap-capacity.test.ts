import {expect,it} from 'vitest';
import {planChart,type PlanOptions,type PlanTreemapSpec} from '../../src/plan.js';

const count=4800;
const input:PlanTreemapSpec={
  title:'Assets',
  family:'treemap',
  root:{id:'all',children:Array.from({length:6},(_,group)=>({
    id:'group-'+group,children:Array.from({length:count/6},(_,i)=>({
      id:'asset-'+group+'-'+i,value:1+i%17,colorValue:i%5,
    })),
  }))},
  colorAxis:{
    type:'continuous',domain:[0,4],missingColor:'#e4e6ed',
    stops:[{at:0,color:'#446b83'},{at:1,color:'#105342'}],
  },
};
const size:PlanOptions={width:820,height:520};

it('preserves the default tree limit and accepts a bounded larger capacity explicitly',()=>{
  expect(planChart(input,size)).toMatchObject({status:'invalid',diagnostic:{reason:'NATIVE_TREE_LIMIT'}});
  const result=planChart(input,{...size,capacity:{points:count+7}});
  expect(result.status).toBe('ok');
  if(result.status!=='ok')return;
  expect(result.frame.observations.filter(o=>o.treemap?.depth===2)).toHaveLength(count);
  const last=result.frame.observations.find(o=>o.id.pointId==='asset-5-799');
  expect(last?.value).toBe(1);
  expect(last?.treemap?.colorValue).toBe(4);
  expect(result.frame.series.flatMap(s=>s.bars??[]).every(rect=>rect.width>0&&rect.height>0)).toBe(true);
});

it('keeps individual values when focusing a flat branch with more than sixteen assets',()=>{
  const branch=input.root.children![2]!;
  const result=planChart({...input,root:branch},{...size,capacity:{points:count+7}});
  expect(result.status).toBe('ok');
  if(result.status!=='ok')return;
  expect(result.frame.series.map(s=>s.id)).toEqual(['group-2']);
  expect(result.frame.observations.filter(o=>o.treemap?.depth===1)).toHaveLength(count/6);
  expect(result.frame.colorAxis).toMatchObject({domain:[0,4],domainSource:'explicit'});
});
