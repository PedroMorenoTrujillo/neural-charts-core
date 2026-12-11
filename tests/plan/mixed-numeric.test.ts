import {describe,expect,it} from 'vitest';
import {planChart,hitTestPlanRegion,type PlanMixedNumericSpec,type PlanOptions} from '../../src/plan.js';

const source = {
  family:'mixed',title:'Observations in a target region',
  axes:{x:{type:'linear',domain:[0,10]},y:{type:'linear',domain:[0,10]}},
  series:[
    {type:'scatter',id:'samples',name:'Samples',data:[{id:'p',x:5,y:5},{id:'q',x:8,y:8}]},
    {type:'polygon',id:'region',name:'Target',data:[
      {id:'a',x:1,y:1},{id:'b',x:9,y:1},{id:'c',x:9,y:9},{id:'d',x:1,y:9},
    ]},
  ],
} as const satisfies PlanMixedNumericSpec;
const size= {width: 480,height: 360};

function frame(input:PlanMixedNumericSpec=source, options:Partial<PlanOptions>={}) {
  const result=planChart(input,{...size,...options});
  if(result.status==='invalid')throw new Error(JSON.stringify(result.diagnostic));
  return result.frame;
}

describe('shared polygon and scatter axes',()=>{
  it('paints regions below the observations, keeps legend order and does not invent polygon hit points',()=>{
    const result=frame();
    expect(result.series.map(series=>series.id)).toEqual(['region','samples']);
    expect(result.legend.map(item=>item.id)).toEqual(['samples','region']);
    expect(result.series[0]?.areaCommands?.at(-1)?.type).toBe('Z');
    expect(result.series[0]?.circles).toBeUndefined();
    expect(result.observations.map(o=>o.id)).toEqual([{seriesId:'samples',pointId:'p'},{seriesId:'samples',pointId:'q'}]);
    const point=result.observations[0]!;
    expect(point).toMatchObject({x:240,y:180,xValue:5,value:5});
    expect(hitTestPlanRegion(result,point.x,point.y)?.id).toEqual(point.id);
    expect(hitTestPlanRegion(result,point.x-20,point.y)).toBeUndefined();
  });

  it('clips an enclosing region with all vertices outside the visible domain and aligns reversed coordinates',()=>{
    const result=frame({...source,axes:{...source.axes,x:{type:'linear',domain:[0,10],reversed:true}}},{
      viewport:{axes:'xy',value:{x:[4,6],y:[4,6]}},includeContinuousPlot:true,
      references:[{id:'middle',axis:'x',value:5}],
    });
    const region=result.series[0]!;
    expect(region.commands).toEqual([]);
    expect(region.areaCommands?.at(-1)?.type).toBe('Z');
    expect(region.areaCommands?.slice(0,-1).map(command=>command.type==='M'||command.type==='L'?[command.x,command.y]:undefined))
      .toEqual(expect.arrayContaining([[432,312],[432,48],[48,48],[48,312]]));
    expect(result.observations).toHaveLength(1);
    expect(result.references?.[0]).toMatchObject({status:'visible',line:{x1:240,x2:240}});
    expect(result.continuousPlot?.x.range).toEqual([432,48]);
  });

  it('keeps the drawable region when all scatter series are hidden',()=>{
    const result=planChart(source,{...size,hiddenSeriesIds:['samples']});
    expect(result.status).toBe('ok');
    if(result.status==='invalid')throw new Error('Unreachable');
    expect(result.frame.observations).toEqual([]);
    expect(result.frame.series.map(series=>series.id)).toEqual(['region']);
    expect(result.frame.legend[0]?.visible).toBe(false);
    expect(frame(source,{hiddenSeriesIds:['region']}).series.map(series=>series.id)).toEqual(['samples']);
  });

  it('rejects invalid region data before painting any scatter marks',()=>{
    const polygon=source.series[1];
    expect(planChart({...source,series:[source.series[0],{...polygon,data:polygon.data.slice(0,2)}]},size)).toMatchObject({
      status:'invalid',diagnostic:{reason:'POLYGON_REQUIRES_THREE_VERTICES'},
    });
    expect(planChart(source,{...size,stacking:'sum'})).toMatchObject({
      status:'invalid',diagnostic:{reason:'UNSUPPORTED_MIXED_NUMERIC_OPTIONS'},
    });
  });
});
