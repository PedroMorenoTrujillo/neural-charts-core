import {describe,expect,it} from 'vitest';
import {hitTestPlanRegion,planChart,type PlanMixedNumericSpec} from '../../src/plan.js';

const size={width:480,height:360};
const data={
  family:'mixed',title:'Signals on two intervals',
  axes:{x:{type:'linear',domain:[0,10]},y:{type:'linear',domain:[0,12]}},
  series:[
    {type:'line',id:'daily',name:'Daily',data:[
      {id:'d0',x:0,y:2},{id:'d1',x:3,y:7},{id:'gap',x:4,y:null},{id:'d2',x:7,y:6},{id:'d3',x:10,y:11},
    ]},
    {type:'interval-column',id:'blocks',name:'Blocks',data:[
      {id:'early',start:0,end:6,y:8},{id:'late',start:6,end:10,y:4},{id:'missing',start:4,end:5,y:null},
    ]},
  ],
} as const satisfies PlanMixedNumericSpec;

describe('mixed columns on explicit numeric intervals',()=>{
  it('crops both intervals and crossing lines when the extent anchors are outside the window',()=>{
    const result=planChart(data,{...size,viewport:{axes:'x',value:{x:[2,8]}}});
    expect(result.status).toBe('ok');
    if(result.status!=='ok')return;
    const frame=result.frame;
    expect(frame.series.map(s=>s.id)).toEqual(['blocks','daily']);
    expect(frame.series[0]?.bars?.map(({pointId,x,width})=>({pointId,x,width})))
      .toEqual([{pointId:'early',x:48,width:256},{pointId:'late',x:304,width:128}]);
    expect(frame.series[1]?.commands?.map(c=>c.type)).toEqual(['M','L','M','L']);
    const observations=frame.observations.filter(o=>o.id.seriesId==='blocks');
    expect(observations.map(o=>[o.id.pointId,o.intervalColumn,o.value])).toEqual([
      ['early',{start:0,end:6},8],['late',{start:6,end:10},4],
    ]);
    expect(hitTestPlanRegion(frame,70,260)?.id.pointId).toBe('early');
  });

  it('honors reversed axes and visibility without changing original bounds',()=>{
    const reversed={...data,axes:{...data.axes,x:{type:'linear' as const,domain:[0,10] as const,reversed:true}}};
    const result=planChart(reversed,{...size,viewport:{axes:'x',value:{x:[2,8]}},hiddenSeriesIds:['daily']});
    expect(result.status).toBe('ok');
    if(result.status!=='ok')return;
    expect(result.frame.series[0]?.bars?.map(bar=>Math.round(bar.x))).toEqual([176,48]);
    expect(result.frame.observations.map(o=>o.intervalColumn)).toEqual([{start:0,end:6},{start:6,end:10}]);
    expect(result.frame.legend.map(item=>item.visible)).toEqual([false,true]);
  });

  it('reports an invalid interval before replacing the caller’s chart',()=>{
    const [line,column]=data.series;
    const result=planChart({...data,series:[line,{...column,data:[{id:'bad',start:8,end:3,y:4}]}]},size);
    expect(result).toMatchObject({status:'invalid',diagnostic:{reason:'BAD_COLUMN_INTERVAL',path:'series[1].data[0]'}});
  });
});
