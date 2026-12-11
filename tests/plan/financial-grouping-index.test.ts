import {expect,it} from 'vitest';
import {createFinancialOhlcGrouping,groupFinancialOhlc,groupFinancialOhlcForWindow} from '../../src/financial.js';

const start=Date.UTC(2024,0,1);
const hour=3_600_000;
const data=Array.from({length:52_000},(_,i)=>({
  id:'reading-'+i,x:start+i*hour,open:12+i%7,high:17+i%7,low:11+i%7,close:14+i%7,volume:i%99,
}));

it('finds exactly the same inclusive windows as one-shot grouping in 52,000 source rows',()=>{
  const grouping=createFinancialOhlcGrouping(data);
  expect(grouping.count).toBe(52_000);
  for(const [first,last,width] of [[0,0,200],[14,140,800],[1350,9000,500],[50_000,51_999,320],[-10,-1,600]]){
    const options={window:[start+first!*hour,start+last!*hour] as const,width:width!};
    expect(grouping.group(options)).toEqual(groupFinancialOhlcForWindow(data,options));
  }
});

it('owns snapshot values and rejects invalid points at construction',()=>{
  const first={...data[0]!},second={...data[1]!};
  const grouping=createFinancialOhlcGrouping([first,second]);
  const options={window:[first.x,second.x] as const,width:600};
  first.close=second.close=50;
  expect(grouping.group(options).buckets.map(bucket=>bucket.point.close)).toEqual([14,15]);
  expect(()=>createFinancialOhlcGrouping([data[1]!,data[0]!])).toThrow(/ordered/);
  expect(()=>createFinancialOhlcGrouping([first,second])).toThrow(/OHLC/);
});

it('honors fixed UTC buckets and keeps every original ID when grouping is disabled',()=>{
  const grouping=createFinancialOhlcGrouping(data);
  const options={window:[start+10*hour,start+48*hour] as const,width:1};
  const daily=grouping.group({...options,unit:'day'});
  expect(daily).toEqual(groupFinancialOhlcForWindow(data,{...options,unit:'day'}));
  expect(daily.unit).toBe('day');
  expect(daily.buckets).toEqual(groupFinancialOhlc(data.slice(10,49),'day'));
  expect(daily.fitsTarget).toBe(false);
  const originals=grouping.group({...options,unit:'none'});
  expect(originals.unit).toBeNull();
  expect(originals.fitsTarget).toBe(false);
  expect(originals.buckets.map(bucket=>bucket.sourceIds[0])).toEqual(data.slice(10,49).map(point=>point.id));
});
