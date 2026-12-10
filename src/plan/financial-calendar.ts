import {invalid,ok,type Result} from '../internal/diagnostics.js';
import {isTimeRange,type FinancialTimeRange} from './financial-time-scale.js';
import {array,fail,number,record,text,ValidationFailure} from '../internal/data/validation.js';

export interface FinancialCalendarSession {
  /** ISO weekdays. Monday is 1 and Sunday is 7. */
  readonly weekdays:readonly (1|2|3|4|5|6|7)[];
  /** Opening minute of the local start day. */
  readonly openMinute:number;
  /** Closing minute. A smaller value closes the following local day. */
  readonly closeMinute:number;
}

export interface FinancialCalendarOptions {
  readonly timeZone:string;
  readonly sessions:readonly FinancialCalendarSession[];
  /** ISO local dates on which no session opens. */
  readonly holidays?:readonly string[];
}

export interface FinancialCalendarWindow {
  readonly domain:FinancialTimeRange;
  readonly sessions:readonly FinancialTimeRange[];
  readonly breaks:readonly FinancialTimeRange[];
}

const minute=60_000,day=86_400_000,maxDate=8.64e15;
const pad=(part:number)=>String(part).padStart(2,'0');

function civilTime(year:number,month:number,date:number,hour=0,minutes=0,seconds=0):number {
  const result=new Date(0);
  result.setUTCFullYear(year,month-1,date);
  return result.setUTCHours(hour,minutes,seconds,0);
}

function localClock(timeZone:string) {
  const format=new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn',{
    timeZone,year:'numeric',month:'2-digit',day:'2-digit',era:'short',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
  });
  return (instant:number):number=>{
    const parts:Record<string,string>={};
    for (const {type,value} of format.formatToParts(instant)) if(type!=='literal')parts[type]=value;
    const year=Number(parts.year);
    return civilTime(parts.era==='BC'?1-year:year,Number(parts.month),Number(parts.day),
      Number(parts.hour),Number(parts.minute),Number(parts.second));
  };
}

function localDateKey(value:number):string {
  const date=new Date(value);
  const year=date.getUTCFullYear();
  return String(year).padStart(4,'0')+'-'+pad(date.getUTCMonth()+1)+'-'+pad(date.getUTCDate());
}

/** Match both offsets at a repeated time and shift nonexistent wall times forward. */
function resolve(local:number,clock:(value:number)=>number,closing:boolean):number {
  const offsets=new Set<number>();
  for(const distance of [-day*1.5,0,day*1.5]){
    const sample=Math.max(-maxDate,Math.min(maxDate,local+distance));
    offsets.add(clock(sample)-sample);
  }
  const candidates=[...offsets].flatMap(offset=>{
    const instant=local-offset;
    return Number.isFinite(instant)&&Math.abs(instant)<=maxDate?[{instant,wall:clock(instant)}]:[];
  });
  const exact=candidates.filter(item=>item.wall===local).map(item=>item.instant);
  if(exact.length)return closing?Math.max(...exact):Math.min(...exact);
  const shifted=candidates.filter(item=>item.wall>local).sort((a,b)=>a.wall-b.wall||a.instant-b.instant)[0];
  if(!shifted)fail('calendar.sessions','UNREPRESENTABLE_SESSION_TIME');
  return shifted.instant;
}

function validateHoliday(value:unknown,index:number):string {
  const path='calendar.holidays['+index+']',key=text(value,path,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(key))fail(path,'BAD_CALENDAR_DATE');
  const [year,month,date]=key.split('-').map(Number);
  if(localDateKey(civilTime(year!,month!,date!))!==key)fail(path,'BAD_CALENDAR_DATE');
  return key;
}

/** Compile weekly sessions into UTC intervals for the discontinuous financial scale. */
export function compileFinancialCalendar(domain:FinancialTimeRange,calendar:FinancialCalendarOptions):Result<FinancialCalendarWindow>{
  try{
    if(!isTimeRange(domain))fail('domain','BAD_CALENDAR_DOMAIN');
    const [start,end]=domain;
    if(end-start>732*day)fail('domain','CALENDAR_WINDOW_LIMIT');
    const input=record(calendar,['timeZone','sessions','holidays'],['timeZone','sessions'],'calendar');
    const zone=text(input.timeZone,'calendar.timeZone',128);
    let clock:(value:number)=>number;
    try{clock=localClock(zone);}catch{fail('calendar.timeZone','BAD_CALENDAR_ZONE');}
    const holidays=new Set(Object.hasOwn(input,'holidays')?array(input.holidays,732,'calendar.holidays').map(validateHoliday):[]);
    const rules=array(input.sessions,28,'calendar.sessions').map((raw,index)=>{
      const path='calendar.sessions['+index+']';
      const rule=record(raw,['weekdays','openMinute','closeMinute'],['weekdays','openMinute','closeMinute'],path);
      const weekdays=new Set(array(rule.weekdays,7,path+'.weekdays').map((value,index)=>number(value,path+'.weekdays['+index+']',1,7)));
      const open=number(rule.openMinute,path+'.openMinute',0,1439),close=number(rule.closeMinute,path+'.closeMinute',0,1439);
      if(!weekdays.size||[...weekdays,open,close].some(value=>!Number.isInteger(value))||open===close)fail(path,'BAD_CALENDAR_SESSION');
      return {weekdays,open,close:close<open?close+1440:close};
    });
    const first=Math.max(-maxDate,Math.floor(clock(start)/day)*day-day);
    const last=Math.min(maxDate,Math.floor(clock(end)/day)*day);
    const slots:FinancialTimeRange[]=[];
    for(let date=first;date<=last;date+=day){
      const weekday=new Date(date).getUTCDay()||7;
      if(holidays.has(localDateKey(date)))continue;
      for (const rule of rules) if(rule.weekdays.has(weekday)){
        const from=Math.max(start,resolve(date+rule.open*minute,clock,false));
        const to=Math.min(end,resolve(date+rule.close*minute,clock,true));
        if(from<to)slots.push([from,to]);
      }
    }
    slots.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    const sessions:FinancialTimeRange[]=[],breaks:FinancialTimeRange[]=[];
    for(const slot of slots){
      const previous=sessions.at(-1);
      if(previous&&slot[0]<=previous[1])sessions[sessions.length-1]=[previous[0],Math.max(previous[1],slot[1])];
      else sessions.push(slot);
    }
    let cursor=start;
    for(const session of sessions){if(cursor<session[0])breaks.push([cursor,session[0]]);cursor=session[1];}
    if(cursor<end)breaks.push([cursor,end]);
    if(breaks.length>512)fail('calendar.sessions','CALENDAR_BREAK_LIMIT');
    return ok(Object.freeze({domain:Object.freeze([start,end] as const),
      sessions:Object.freeze(sessions.map(range=>Object.freeze(range))),breaks:Object.freeze(breaks.map(range=>Object.freeze(range)))}));
  }catch(error){
    if(error instanceof ValidationFailure)return {status:'invalid',diagnostic:error.diagnostic};
    return invalid('INVALID_CONFIG','BAD_FINANCIAL_CALENDAR','calendar');
  }
}
