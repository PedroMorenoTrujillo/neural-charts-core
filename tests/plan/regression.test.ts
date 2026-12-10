import {expect,test} from 'vitest';
import {planChart,type PlanRegressionSpec,type PlanSpec} from '../../src/plan.js';
import {describePolynomialRegression,describeRegression} from '../../src/plan/regression-statistics.js';
import {planRegression} from '../../src/plan/regression.js';
const source:PlanRegressionSpec={family:'regression',title:'Measured XY',axes:{x:{type:'linear'},y:{type:'linear',title:'ms'}},series:[{id:'measured',name:'Measured',data:[{id:'a',x:1,y:3},{id:'b',x:2,y:5},{id:'c',x:3,y:7}]}]};
const size={width:320,height:300};

test('reports unrepresentable fitted coefficients at the source series', () => {
  const data=[{id:'p0',x:0,y:0},{id:'p1',x:Number.MIN_VALUE,y:1e308}];
  expect(planRegression({...source,series:[{...source.series[0]!,data}]},size)).toMatchObject({
    status:'invalid',diagnostic:{reason:'UNREPRESENTABLE_REGRESSION_MODEL',path:'series[0]'},
  });
});

test('keeps the fitted model while omitting a line outside the explicit displayed Y range', () => {
  const result=planRegression({...source,axes:{...source.axes,y:{type:'linear',domain:[9,12]}}},size);
  if(result.status==='invalid')throw Error(JSON.stringify(result.diagnostic));
  expect(result.frame.regression?.models).toMatchObject([{slope:2,intercept:1}]);
  expect(result.frame.series.filter(series=>series.id.startsWith('ols:'))).toEqual([]);
  expect(result.frame.observations).toEqual([]);
});

test('normalizes opposing finite X extremes without changing predictions or variance', () => {
  const pairs = [{x: -1e308, y: -1e308}, {x: 0, y: 0}, {x: 1e308, y: 1e308}];
  const fit = describeRegression('linear', pairs, 0);
  if (fit.status !== 'ok' || fit.summary.status !== 'ready' || !fit.predict) throw Error(JSON.stringify(fit));
  expect(fit.summary).toMatchObject({slope: 1, intercept: 0, rSquared: 1});
  expect(fit.predict(5e307) / 5e307).toBeCloseTo(1, 14);
  expect(fit.predict(-5e307) / -5e307).toBeCloseTo(1, 14);
});

test('preserves original plot and line identities with independent series metadata', () => {
  const measured = source.series[0]!;
  const input = {...source, description: 'Observed fit', series: [{...measured, color: '#AABBCC'}]};
  const view = frame(input, {...size, viewport: {axes: 'xy', value: {x: [1,2], y: [3,5]}}});
  expect(view.description).toBe(input.description);
  expect(view.legend[0]).toMatchObject({id: measured.id, color: '#aabbcc', visible: true});
  expect(view.observations.filter(point => point.regression?.type === 'sample').map(point => point.id.pointId)).toEqual(['a','b']);
  expect(view.regression?.models[0]).toMatchObject({status: 'ready', slope: 2, intercept: 1});
});

test('rejects derived-chart source errors and unknown support identities at their own boundaries', () => {
  expect(planRegression({...source, series: [...source.series, source.series[0]!]}, size)).toMatchObject({
    status: 'invalid', diagnostic: {path: 'series[1].id'},
  });
  expect(planRegression(source, {...size, hiddenSeriesIds: ['not-a-fit']})).toMatchObject({
    status: 'invalid', diagnostic: {reason: 'UNKNOWN_REGRESSION_SERIES', path: 'options.hiddenSeriesIds'},
  });
  const invalidReference = {...size, references: [{id: 'invalid', axis: 'y', value: 'not-a-number'}]};
  expect(planRegression(source, invalidReference as unknown as Parameters<typeof planRegression>[1])).toMatchObject({
    status: 'invalid', diagnostic: {path: 'options.references[0].value'},
  });
  const sizeOverflow = Array.from({length: 9}, (_, i) => ({...source.series[0]!, id: 'sample-' + i}));
  expect(planRegression({...source, series: sizeOverflow}, size)).toMatchObject({status: 'invalid', diagnostic: {path: 'spec'}});
  const malformed = {...source, series: [{...source.series[0]!, data: [{id: 'a'.repeat(97), x: 1, y: 2}]}]};
  expect(planRegression(malformed, size)).toMatchObject({status: 'invalid', diagnostic: {reason: 'BAD_REGRESSION_SAMPLE'}});
});
function frame(spec=source,options:Parameters<typeof planChart>[1]=size){const r=planChart(spec,options);if(r.status==='invalid')throw Error(JSON.stringify(r));return r.frame;}
test('real scatter and OLS share a frame while original values remain original',()=>{
  const f=frame();expect(f.family).toBe('regression');expect(f.regression?.method).toBe('ordinary-least-squares');const model=f.regression!.models[0]!;if(model.status!=='ready')throw Error('Expected a fit');expect(model.slope).toBeCloseTo(2,12);expect(model.intercept).toBeCloseTo(1,12);expect(model.rSquared).toBeCloseTo(1,12);expect(model.sampleCount).toBe(3);
  expect(f.observations.filter(p=>p.regression?.type==='sample').map(p=>[p.id.pointId,p.xValue,p.value])).toEqual([['a',1,3],['b',2,5],['c',3,7]]);expect(f.series.find(s=>s.id==='measured')?.circles).toHaveLength(3);expect(f.series.find(s=>s.id==='ols:measured')?.commands?.map(c=>c.type)).toEqual(['M','L']);expect(f.observations.filter(p=>p.regression?.type==='fit').every(p=>p.hit?.type==='polygon')).toBe(true);
});
test('known noisy observations produce the independent least-squares result',()=>{
  const r=describeRegression('a',[{x:1,y:2},{x:2,y:4},{x:3,y:5},{x:4,y:4},{x:5,y:5}],0);if(r.status!=='ok'||r.summary.status!=='ready')throw Error('Expected model');expect(r.summary.slope).toBeCloseTo(.6,12);expect(r.summary.intercept).toBeCloseTo(2.2,12);expect(r.summary.rSquared).toBeCloseTo(.6,12);expect(r.predict!(3)).toBeCloseTo(4,12);
});
test('shifted timestamps retain small source differences rather than losing precision in raw squares',()=>{
  const r=describeRegression('a',Array.from({length:8},(_,i)=>({x:1e12+i,y:2+3*i})),0);if(r.status!=='ok'||r.summary.status!=='ready')throw Error('Expected shifted model');expect(r.summary.slope).toBeCloseTo(3,12);expect(r.summary.intercept).toBe(-3e12+2);expect(r.predict!(1e12+4)).toBeCloseTo(14,12);expect(r.summary.rSquared).toBe(1);
});
test('large opposite-sign values avoid raw square overflow',()=>{
  const r=describeRegression('a',[{x:-1,y:-1e308},{x:0,y:0},{x:1,y:1e308}],0);if(r.status!=='ok'||r.summary.status!=='ready')throw Error('Expected scaled model');expect(r.summary.slope).toBe(1e308);expect(r.summary.intercept).toBe(0);expect(r.predict!(.5)).toBe(5e307);
});
test('unrepresentable physical coefficients are diagnosed instead of silently becoming zero or infinity',()=>expect(describeRegression('a',[{x:1e-308,y:1e308},{x:2e-308,y:1.5e308}],0).status).toBe('invalid'));
test('constant response is a genuine zero slope with undefined R²',()=>{
  const f=frame({...source,series:[{id:'zero',name:'Actual zero',data:[{id:'a',x:1,y:0},{id:'b',x:2,y:0}]}]});expect(f.regression?.models[0]).toMatchObject({status:'ready',slope:0,intercept:0,rSquared:null});expect(f.observations.every(p=>p.value===0)).toBe(true);
});
test.each([[{id:'a',x:1,y:2}],[{id:'a',x:1,y:2},{id:'b',x:1,y:4}]].map(data=>({data})))('insufficient or constant-X samples keep the original points without inventing a fit',({data})=>{
  const f=frame({...source,series:[{id:'s',name:'Source',data}]});expect(f.regression?.models[0]?.status).toBe(data.length===1?'insufficient-data':'constant-x');expect(f.series.map(s=>s.id)).toEqual(['s']);expect(f.legend).toHaveLength(1);expect(f.observations.every(p=>p.regression?.type==='sample')).toBe(true);
});
test('unknown coordinates are counted and omitted from fitting rather than converted to zero',()=>{
  const data=[...source.series[0]!.data,{id:'missing-x',x:null,y:5},{id:'missing-y',x:2,y:null}],f=frame({...source,series:[{...source.series[0]!,data}]});expect(f.regression?.models[0]).toMatchObject({sampleCount:3,missingCount:2});expect(f.observations.filter(p=>p.regression?.type==='sample')).toHaveLength(3);
});
test('a fit crosses a cropped window even when both original fit endpoints are outside it',()=>{
  const f=frame(source,{...size,viewport:{axes:'x',value:{x:[1.2,1.8]}}});expect(f.observations.filter(p=>p.regression?.type==='sample')).toEqual([]);const fitted=f.observations.filter(p=>p.regression?.type==='fit');expect(fitted).toHaveLength(2);expect(fitted[0]?.xValue).toBeCloseTo(1.2,12);expect(fitted[0]?.value).toBeCloseTo(3.4,12);expect(fitted[1]?.value).toBeCloseTo(4.6,12);expect(f.series.find(s=>s.id==='ols:measured')?.commands).toHaveLength(2);
});
test('raw and fitted visibility are independent and re-fitting never depends on visibility',()=>{
  const base=frame(),fitOnly=frame(source,{...size,hiddenSeriesIds:['measured']}),rawOnly=frame(source,{...size,hiddenSeriesIds:['ols:measured']});expect(fitOnly.observations.every(p=>p.regression?.type==='fit')).toBe(true);expect(rawOnly.observations.every(p=>p.regression?.type==='sample')).toBe(true);expect(fitOnly.regression).toEqual(base.regression);expect(rawOnly.regression).toEqual(base.regression);
});

test.each([2,3] as const)('degree %i solves least squares with repeated inputs and a known residual',degree=>{
  const prediction=(x:number)=>2+3*x-4*x*x+(degree===3?2*x*x*x:0);
  const residual=[1,-4,6,-4,1];
  // The fourth finite difference is orthogonal to polynomials of degree at most three.
  const points=[...residual.map((error,i)=>({x:i-2,y:prediction(i-2)+error})),{x:0,y:prediction(0)}];
  const fit=describePolynomialRegression('known',points,2,degree);
  if(fit.status!=='ok'||fit.summary.status!=='polynomial-ready'||!fit.predict)throw Error(JSON.stringify(fit));
  expect(fit.summary).toMatchObject({sampleCount:6,missingCount:2,polynomial:{degree}});
  expect(fit.summary.polynomial.coefficients).toHaveLength(degree+1);
  for(const x of [-2,-1.25,0,.4,1.4,2])expect(fit.predict(x)).toBeCloseTo(prediction(x),11);
  const mean=points.reduce((sum,p)=>sum+p.y,0)/points.length, total=points.reduce((sum,p)=>sum+(p.y-mean)**2,0);
  expect(fit.summary.rSquared).toBeCloseTo(1-70/total,13);
});

test('scaled polynomial fitting preserves nearby large inputs and opposing finite extremes',()=>{
  const xStart=1e15,yStart=2**64,step=2**16,predict=(t:number)=>yStart+step*(2+3*t-t*t+2*t*t*t);
  const points=[-2,-1,0,1,2].map(t=>({x:xStart+t,y:predict(t)}));
  const shifted=describePolynomialRegression('big',points,0,3);
  if(shifted.status!=='ok'||!shifted.predict)throw Error(JSON.stringify(shifted));
  expect((shifted.predict(xStart+.5)-yStart)/step).toBe((predict(.5)-yStart)/step);
  const extremes=describePolynomialRegression('extreme',[-1,-.5,0,.5,1].map(t=>({x:t*1e308,y:t*t*1e308})),0,2);
  if(extremes.status!=='ok'||!extremes.predict)throw Error(JSON.stringify(extremes));
  expect(extremes.predict(2.5e307)/1e308).toBeCloseTo(.0625,14);
});

test('singular fits retain source observations and report their degree',()=>{
  for(const [xs,status] of [[[0,1,2],'insufficient-data'],[[1,1,1,1],'constant-x'],[[1,1,2,2,3],'singular']] as const){
    const f=frame({...source,regressionDegree:3,series:[{id:'p',name:'Repeated',data:xs.map((x,i)=>({id:String(i),x,y:i}))}]});
    expect(f.regression?.models[0]).toMatchObject({status,degree:3,sampleCount:xs.length});
    expect(f.observations.filter(p=>p.regression?.type==='sample')).toHaveLength(xs.length);
    expect(f.series.map(s=>s.id)).toEqual(['p']);
  }
});

test('cubic geometry keeps separate clipped runs and visible fit anchors without extrapolation',()=>{
  const series=[{id:'p',name:'Cubic',data:Array.from({length:9},(_,i)=>{const x=i/2-2;return {id:String(i),x,y:x*x*x-x};})}];
  const spec={...source,regressionDegree:3 as const,axes:{x:{type:'linear' as const,reversed:true},y:{type:'linear' as const,domain:[.2,6] as const,nice:false}},series};
  const f=frame(spec), fit=f.series.find(s=>s.id==='ols:p');
  expect(f.regression).toMatchObject({degree:3,models:[{status:'polynomial-ready',minX:-2,maxX:2}]});
  expect(fit?.commands?.filter(command=>command.type==='M')).toHaveLength(2);
  expect(fit?.commands?.filter(command=>command.type==='L').length).toBeGreaterThan(10);
  const fitted=f.observations.filter(p=>p.regression?.type==='fit');
  expect(fitted.every(p=>p.xValue!>=-2&&p.xValue!<=2&&p.value>=.2&&p.value<=6)).toBe(true);
  const visible=frame(spec,{...size,viewport:{axes:'x',value:{x:[1.2,1.4]}}});
  expect(visible.observations.filter(p=>p.regression?.type==='sample')).toEqual([]);
  expect(visible.observations.filter(p=>p.regression?.type==='fit').map(p=>p.xValue)[0]).toBeCloseTo(1.2,12);
});
test('all-unknown input and empty source retain explicit unavailable-model metadata',()=>{
  for(const data of [[],[{id:'a',x:null,y:null}]]){const r=planChart({...source,series:[{id:'s',name:'Source',data}]},size);expect(r.status).toBe('empty');if(r.status==='invalid')throw Error('Unexpected invalid');expect(r.frame.regression?.models[0]?.status).toBe('insufficient-data');expect(r.frame.family).toBe('regression');}
});
test.each([320,768])('bounded original input and derived geometry remain finite at width %i',width=>{
  const data=Array.from({length:4096},(_,i)=>({id:String(i),x:i,y:i*2+Math.sin(i)})),f=frame({...source,series:[{id:'large',name:'Large original input',data}]},{width,height:340});expect(f.observations).toHaveLength(4098);expect(f.regression?.models[0]?.sampleCount).toBe(4096);expect(f.observations.every(p=>[p.x,p.y,p.value].every(Number.isFinite))).toBe(true);
});
test.each([
  {...source,series:[{id:'ols:reserved',name:'Reserved',data:[]}]},
  {...source,series:[{...source.series[0]!,data:[{id:'x',x:Infinity,y:1}]}]},
  {...source,series:[{...source.series[0]!,data:Array.from({length:4097},(_,i)=>({id:String(i),x:i,y:i}))}]},
])('rejects malformed, reserved or excessive original input',value=>expect(planChart(value as PlanSpec,size).status).toBe('invalid'));
