import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {compileFinancialCalendar,createFinancialTimeScale,type FinancialCalendarOptions,type FinancialTimeRange} from '../../dist/financial.js';

const utc=(date:string)=>Date.parse(date);
const regular:FinancialCalendarOptions={
  timeZone:'America/New_York',
  sessions:[{weekdays:[1,2,3,4,5],openMinute:570,closeMinute:960}],
};

test('compresses the weekend and a holiday while following the local DST offset',()=>{
  const domain:FinancialTimeRange=[utc('2025-03-07T00:00Z'),utc('2025-03-12T00:00Z')];
  const calendar=compileFinancialCalendar(domain,{...regular,holidays:['2025-03-10']});
  assert.equal(calendar.status,'ok');
  const fridayClose=utc('2025-03-07T21:00Z'),tuesdayOpen=utc('2025-03-11T13:30Z');
  assert.deepEqual(calendar.value.sessions,[
    [utc('2025-03-07T14:30Z'),fridayClose],
    [tuesdayOpen,utc('2025-03-11T20:00Z')],
  ]);
  const scale=createFinancialTimeScale(domain,calendar.value.breaks);
  const boundary=scale.toElapsed(fridayClose)!;
  assert.equal(scale.toElapsed(tuesdayOpen),boundary);
  assert.equal(scale.toElapsed(utc('2025-03-10T18:00Z')),null);
  assert.equal(scale.fromElapsed(boundary,'earlier'),fridayClose);
  assert.equal(scale.fromElapsed(boundary,'later'),tuesdayOpen);
});

test('resolves repeated and nonexistent wall-clock times and overnight sessions',()=>{
  const repeated=compileFinancialCalendar([utc('2025-11-02T03:00Z'),utc('2025-11-02T09:00Z')],{
    ...regular,sessions:[{weekdays:[7],openMinute:75,closeMinute:105}],
  });
  assert.equal(repeated.status,'ok');
  assert.deepEqual(repeated.value.sessions,[[utc('2025-11-02T05:15Z'),utc('2025-11-02T06:45Z')]]);
  const spring=compileFinancialCalendar([utc('2025-03-09T05:00Z'),utc('2025-03-09T10:00Z')],{
    ...regular,sessions:[{weekdays:[7],openMinute:135,closeMinute:240}],
  });
  assert.equal(spring.status,'ok');
  assert.deepEqual(spring.value.sessions,[[utc('2025-03-09T07:15Z'),utc('2025-03-09T08:00Z')]]);
  const overnight=compileFinancialCalendar([utc('2025-03-08T00:00Z'),utc('2025-03-08T05:00Z')],{
    timeZone:'UTC',sessions:[{weekdays:[5],openMinute:1320,closeMinute:120}],
  });
  assert.equal(overnight.status,'ok');
  assert.deepEqual(overnight.value.sessions,[[utc('2025-03-08T00:00Z'),utc('2025-03-08T02:00Z')]]);
});

test('returns a closed window deterministically and diagnoses invalid calendars',()=>{
  const domain=[utc('2025-03-08T00:00Z'),utc('2025-03-09T00:00Z')] as const;
  const closed=compileFinancialCalendar(domain,regular);
  assert.equal(closed.status,'ok');
  assert.deepEqual(closed.value.sessions,[]);
  assert.deepEqual(closed.value.breaks,[domain]);
  assert.equal(compileFinancialCalendar(domain,{...regular,timeZone:'Not/AZone'}).status,'invalid');
  assert.equal(compileFinancialCalendar(domain,{...regular,holidays:['2025-02-29']}).status,'invalid');
});
