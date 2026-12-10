import {expect, test} from 'vitest';
import {planChart,type PlanMixedErrorbarSpec,type PlanOptions} from '../../src/plan.js';

const source:PlanMixedErrorbarSpec={
  family:'mixed',title:'Uncertainty',axes:{
    x:{type:'category',values:[{id:'one',label:'One'},{id:'two',label:'Two'},{id:'three',label:'Three'}]},
    y:{type:'linear',nice:false},
  },
  series:[
    {type:'line',id:'target',name:'Target',data:[{id:'l',x:'one',y:7},{id:'l2',x:'two',y:8}]},
    {type:'errorbar',id:'range',name:'Uncertainty',linkedTo:'actual',data:[
      {id:'e',x:'one',low:-4,high:21},{id:'fixed',x:'two',low:12,high:12},{id:'missing',x:'three',low:null,high:null},
    ]},
    {type:'column',id:'actual',name:'Actual',data:[{id:'c',x:'one',y:11},{id:'c2',x:'two',y:13}]},
    {type:'column',id:'forecast',name:'Forecast',data:[{id:'f',x:'one',y:10},{id:'f2',x:'two',y:14}]},
  ],
};
const size={width:650,height:380};
function frame(spec=source,options:PlanOptions=size){
  const result=planChart(spec,options);
  if(result.status==='invalid')throw Error(JSON.stringify(result.diagnostic));
  return result.frame;
}

test('inherits a linked column scale and supports an uncertainty-only axis',()=>{
  const data:PlanMixedErrorbarSpec={
    ...source,
    axes:{...source.axes,secondaryY:{type:'linear',nice:false,domain:[0,125]},
      additionalY:[{id:'pressure',side:'left',axis:{type:'linear',nice:false}}]},
    series:[
      {type:'line',id:'baseline',name:'Baseline',data:[{id:'b1',x:'one',y:7},{id:'b2',x:'two',y:8}]},
      {type:'column',id:'a',name:'Rain',yAxis:'secondary',data:[{id:'rain',x:'one',y:95}]},
      {type:'errorbar',id:'e',name:'Uncertainty',linkedTo:'a',data:[{id:'spread',x:'one',low:70,high:140}]},
      {type:'errorbar',id:'p',name:'Pressure limits',yAxis:'pressure',data:[{id:'pressure',x:'one',low:980,high:1015}]},
    ],
  };
  const result=frame(data,{...size,viewport:{axes:'xy'}});
  const rain=result.series.find(series=>series.id==='a')!.bars![0]!;
  const uncertainty=result.observations.find(point=>point.id.pointId==='spread')!;
  expect(uncertainty).toMatchObject({valueAxis:'secondary',lowValue:70,highValue:140});
  expect(uncertainty.x).toBeCloseTo(rain.x+rain.width/2);
  expect(uncertainty.errorbar?.commands).toHaveLength(4);
  expect(result.additionalYAxes?.[0]).toMatchObject({domain:[980,1015],seriesIds:['p']});
  expect(result.observations.find(point=>point.id.pointId==='pressure')).toMatchObject({valueAxisId:'pressure',lowValue:980,highValue:1015});
  expect(result.grid.every(tick=>tick.value===undefined||tick.value<20)).toBe(true);

  const wrongAxis=planChart({...data,series:data.series.map(item=>item.id==='e'?{...item,yAxis:'primary'}:item)},size);
  expect(wrongAxis.status).toBe('invalid');
  if(wrongAxis.status==='invalid')expect(wrongAxis.diagnostic.reason).toBe('ERRORBAR_LINK_AXIS_MISMATCH');
});

test('shares the category and value scales and paints a linked error glyph over columns and lines',()=>{
  const result=frame(source,{...size,viewport:{axes:'xy'}});
  expect(result.mixedErrorbars?.mode).toBe('errorbar');
  expect(result.mixedRanges).toBeUndefined();
  expect(result.series.map(series=>series.id)).toEqual(['actual','forecast','target','range']);
  expect(result.legend.map(series=>series.id)).toEqual(['target','range','actual','forecast']);
  expect(result.viewport?.bounds.y).toMatchObject({domain:[-4,21]});
  const bar=result.series[0]!.bars![0]!,error=result.observations.find(point=>point.id.pointId==='e')!;
  expect(error.x).toBeCloseTo(bar.x+bar.width/2);
  expect(error.group?.coordinate).toBe(result.labels[0]!.x);
  expect(error.group?.coordinate).not.toBe(error.x);
  expect(error).toMatchObject({lowValue:-4,highValue:21});
  expect(error.errorbar?.commands.map(c=>c.type)).toEqual(['M','L','M','L','M','L']);
  expect(result.observations.find(point=>point.id.pointId==='fixed')?.errorbar?.commands).toHaveLength(2);
  expect(result.observations.some(point=>point.id.pointId==='missing')).toBe(false);
});

test('retains the range when its linked source is hidden and honors fixed or zoomed bounds',()=>{
  const result=frame({...source,axes:{...source.axes,y:{type:'linear',domain:[0,14],reversed:true}}},{
    ...size,hiddenSeriesIds:['actual'],viewport:{axes:'xy',value:{y:[3,10]}},
  });
  const error=result.observations.find(point=>point.id.pointId==='e')!;
  expect(error.x).toEqual(result.labels[0]!.x);
  expect(error).toMatchObject({lowValue:-4,highValue:21});
  expect(error.errorbar?.commands).toHaveLength(2);
  expect(error.errorbar?.commands[0]).toMatchObject({y:14});
  expect(result.viewport?.bounds.y).toMatchObject({domain:[0,14]});
  const hidden=frame(source,{...size,hiddenSeriesIds:['range'],viewport:{axes:'y'}});
  expect(hidden.legend.find(item=>item.id==='range')?.visible).toBe(false);
  expect(hidden.viewport?.bounds.y).toMatchObject({domain:[0,14]});
  expect(hidden.observations.some(point=>point.errorbar)).toBe(false);
  const errorsOnly=frame(source,{...size,hiddenSeriesIds:['actual','forecast','target']});
  expect(errorsOnly.observations).toHaveLength(2);
});

test('rejects invalid endpoints and links',()=>{
  const range=source.series[1]!;
  for(const series of [
    {...range,linkedTo:'unknown'},
    {...range,data:[{id:'a',x:'one',low:11,high:10}]},
    {...range,data:[{id:'a',x:'one',low:null,high:10}]},
    {...range,data:[{id:'a',x:'unknown',low:0,high:10}]},
  ]) expect(planChart({...source,series:[source.series[0],series]} as PlanMixedErrorbarSpec,size).status).toBe('invalid');
});
