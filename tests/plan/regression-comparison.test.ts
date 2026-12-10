import {expect, test} from 'vitest';
import {planChart, type PlanRegressionSpec} from '../../src/plan.js';

const observations = Array.from({length:7},(_,i)=>({id:'m'+i,x:i-3,y:(i-3)**3+4*(i-3)**2+5}));
const source:PlanRegressionSpec = {
  family:'regression', title:'Curve comparison', axes:{x:{type:'linear'},y:{type:'linear'}},
  series:[{id:'measured',name:'Measured',data:observations}],
};
const comparison:PlanRegressionSpec = {...source,regressionDegrees:[3,1,2]};
const size = {width:700,height:430};

function frame(spec:PlanRegressionSpec,options:Parameters<typeof planChart>[1]=size) {
  const result = planChart(spec, options);
  if (result.status==='invalid') throw Error(JSON.stringify(result.diagnostic));
  return result.frame;
}

test('draws each model on common axes and preserves measured point identities and values',()=>{
  const f=frame(comparison);
  expect(f.regression?.degrees).toEqual([3,1,2]);
  expect(f.regression?.models.map(model=>[model.fitDegree,model.fitSeriesId])).toEqual([
    [3,'ols:3:measured'],[1,'ols:1:measured'],[2,'ols:2:measured'],
  ]);
  expect(f.series.map(s=>s.id)).toEqual(['ols:3:measured','ols:1:measured','ols:2:measured','measured']);
  const measured=f.observations.filter(o=>o.regression?.type==='sample');
  expect(measured.map(o=>[o.id.pointId,o.xValue,o.value])).toEqual(observations.map(p=>[p.id,p.x,p.y]));
  const fits=f.observations.filter(o=>o.regression?.type==='fit');
  expect(fits.filter(o=>o.regression?.fitDegree===1).length).toBeGreaterThan(2);
  expect(fits.filter(o=>o.regression?.fitDegree===3).every(o=>Math.abs(o.value-(o.xValue!**3+4*o.xValue!**2+5))<1e-10)).toBe(true);
});

test('independently hides each fit and clips the visible predictions without changing models',()=>{
  const f=frame(comparison,{...size,hiddenSeriesIds:['ols:2:measured'],viewport:{axes:'x',value:{x:[-1,2]}}});
  expect(f.legend.find(s=>s.id==='ols:2:measured')?.visible).toBe(false);
  expect(f.regression?.models).toHaveLength(3);
  expect(f.series.some(s=>s.id==='ols:2:measured')).toBe(false);
  const fitted=f.observations.filter(o=>o.regression?.type==='fit');
  expect(fitted.every(o=>o.xValue!>=-1&&o.xValue!<=2)).toBe(true);
});

test('fits all eight bounded sources without treating fitted extremes as extra source series',()=>{
  const f=frame({...comparison,series:Array.from({length:8},(_,i)=>({id:'measured'+i,name:'Measured '+i,data:observations}))});
  expect(f.series).toHaveLength(32);
  expect(f.regression?.models).toHaveLength(24);
  expect(f.legend.every(item=>!item.id.startsWith('ols:extent:'))).toBe(true);
  expect(f.observations.filter(o=>o.regression?.type==='sample')).toHaveLength(56);
});

test('retains the scalar identity and rejects malformed or conflicting degree choices',()=>{
  const f=frame({...source,regressionDegree:3});
  expect(f.series.some(s=>s.id==='ols:measured')).toBe(true);
  expect(f.regression?.degree).toBe(3);
  expect(f.regression?.degrees).toBeUndefined();
  for (const patch of [{regressionDegrees:[]},{regressionDegrees:[2,2]},{regressionDegrees:[4]},
    {regressionDegrees:[2],regressionDegree:3},{regressionDegree:null}]) {
    expect(planChart({...source,...patch} as PlanRegressionSpec,size).status).toBe('invalid');
  }
});
