import {expect, it} from 'vitest';
import {planFinancialChart,type PlanFinancialSpec} from '../../src/financial.js';
import {transformPlanViewport,type PlanOptions} from '../../src/plan.js';

const hour=3_600_000;
const friday=Date.UTC(2026,0,9,15),monday=Date.UTC(2026,0,12,9);
const weekend=[friday+2*hour,monday] as const;
const domain=[friday,monday+2*hour] as const;
const data=[
  {id:'fri',x:friday+hour,open:12,high:15,low:11,close:14},
  {id:'sat',x:friday+24*hour,open:15,high:16,low:11,close:12},
  {id:'mon',x:monday+hour,open:14,high:15,low:12,close:13},
];
const source:PlanFinancialSpec={family:'candlestick',title:'Trading sessions',axes:{x:{type:'time',domain,breaks:[weekend]},y:{type:'linear'}},series:[{id:'orders',name:'Orders',data}]};
const size={width:400,height:280};

function render(spec:PlanFinancialSpec=source,options:PlanOptions=size){
  const result=planFinancialChart(spec, options);
  if(result.status==='invalid')throw Error(JSON.stringify(result));
  return result.frame;
}

it('compresses the weekend and keeps actual tick dates, point identities and OHLC values',()=>{
  const extent = render(), fullWidth=size.width-32;
  expect(extent.viewport?.financialTimeBreaks).toEqual([weekend]);
  expect(extent.viewport?.displayed.x).toEqual(domain);
  expect(extent.observations.map(p=>[p.id.pointId,p.xValue,p.financial?.close])).toEqual([['fri',friday+hour,14],['mon',monday+hour,13]]);
  expect(extent.observations[0]!.x).toBeCloseTo(16+fullWidth/4,13);
  expect(extent.observations[1]!.x).toBeCloseTo(16+fullWidth*3/4,13);
  expect(extent.labels.every(tick=>tick.type==='time'&&(tick.value!<=weekend[0]||tick.value!>=weekend[1]))).toBe(true);
  expect(extent.labels.every(tick=>Date.parse(tick.label)===tick.value)).toBe(true);
  expect(extent.series[0]?.bars?.map(bar=>bar.pointId)).toEqual(['fri','mon']);
  const continuous=render({...source,axes:{...source.axes,x:{type:'time',domain}}});
  expect(continuous.viewport?.financialTimeBreaks).toBeUndefined();
  expect(continuous.observations.map(point=>point.id.pointId)).toEqual(['fri','sat','mon']);
});

it('transforms pan and zoom in visible time and returns a UTC viewport across sessions',()=>{
  const initial=render(source,{...size,viewport:{axes:'x',value:{x:[friday,weekend[0]]}}});
  const pan=transformPlanViewport(initial.viewport!,{type:'pan',delta:{x:.5}});
  expect(pan).toEqual({status:'ok',value:{x:[friday+hour,monday+hour]}});
  if(pan.status!=='ok')throw Error('Expected pan');
  const panned=render(source,{...size,viewport:{axes:'x',value:pan.value}});
  const zoom=transformPlanViewport(panned.viewport!,{type:'zoom',factor:2,anchor:{x:.5}});
  expect(zoom).toEqual({status:'ok',value:{x:[friday+1.5*hour,monday+.5*hour]}});
  expect(transformPlanViewport(panned.viewport!,{type:'reset'})).toEqual({status:'ok',value:{}});
  const snapped=render(source,{...size,viewport:{axes:'x',value:{x:[friday+24*hour,monday+hour]}}});
  expect(snapped.viewport?.value.x).toEqual([monday,monday+hour]);
});

it('projects references on the compressed axis and rejects unavailable windows and options',()=>{
  const frame=render(source,{...size,references:[{id:'open',axis:'x',value:monday},{id:'closed',axis:'x',value:friday+24*hour}]});
  const open=frame.references?.find(mark=>mark.id==='open');
  expect(open).toMatchObject({status:'visible',line:{x1:200,x2:200}});
  expect(frame.references?.find(mark=>mark.id==='closed')).toMatchObject({status:'unavailable'});
  expect(planFinancialChart(source,{...size,viewport:{axes:'x',value:{x:[friday+10*hour,friday+24*hour]}}})).toMatchObject({status:'invalid',diagnostic:{reason:'EMPTY_FINANCIAL_TIME_WINDOW'}});
  for(const x of [{type:'linear',breaks:[weekend]},{type:'time',breaks:[[monday,friday]]},{type:'time',domain,breaks:[domain]}]){
    expect(planFinancialChart({...source,axes:{...source.axes,x:x as PlanFinancialSpec['axes']['x']}},size).status).toBe('invalid');
  }
  expect(planFinancialChart({...source,family:'renko'},size)).toMatchObject({status:'invalid',diagnostic:{reason:'FINANCIAL_TIME_BREAKS_REQUIRE_TIME_AXIS'}});
});
