import type {PlanFinancialPoint} from '../public/financial-plan-types.js';
import type {FinancialWindowPoint} from './financial-window.js';

const day = 86_400_000;
const interval = {minute: 60_000, hour: 3_600_000, day, week: 7 * day} as const;
const dateLimit = 8.64e15;
const pointLimit = 100_000;

export type FinancialGroupingUnit = keyof typeof interval | 'month';
const groupingUnits = ['minute', 'hour', 'day', 'week', 'month'] as const satisfies readonly FinancialGroupingUnit[];
export interface FinancialOhlcBucket {
  readonly point: PlanFinancialPoint;
  readonly sourceIds: readonly string[];
}
export interface FinancialOhlcWindowOptions {
  /** Inclusive UTC epoch milliseconds. Equal endpoints select one instant. */
  readonly window: readonly [number, number];
  /** Width of the plotted data in logical pixels. */
  readonly width: number;
  /** Target spacing between buckets in logical pixels. Defaults to 8. */
  readonly minPixelsPerGroup?: number;
  /** Omit to group by plot width. Use 'none' to retain the original sessions. */
  readonly unit?: FinancialGroupingUnit | 'none';
}
export interface FinancialOhlcWindowResult {
  readonly window: readonly [number, number];
  /** First and last timestamps of matching source rows, including gaps. */
  readonly visibleDomain: readonly [number, number] | null;
  /** Null when the visible rows fit without grouping. */
  readonly unit: FinancialGroupingUnit | null;
  readonly targetBuckets: number;
  readonly fitsTarget: boolean;
  readonly buckets: readonly FinancialOhlcBucket[];
}
/** Owned, ordered observations for repeated queries over the same source. */
export interface FinancialOhlcGrouping {
  readonly count:number;
  group(options:FinancialOhlcWindowOptions):FinancialOhlcWindowResult;
}
export type FinancialScalarGroupingRule = 'first' | 'last' | 'minimum' | 'maximum' | 'sum' | 'mean';
export interface FinancialScalarGroupingOptions extends FinancialOhlcWindowOptions {
  readonly rule: FinancialScalarGroupingRule;
  /** Milliseconds from the UTC epoch. Supported for fixed-length buckets. */
  readonly origin?: number;
}
export interface FinancialScalarBucket {
  readonly point: FinancialWindowPoint;
  readonly sourceIds: readonly string[];
}
export interface FinancialScalarWindowResult extends Omit<FinancialOhlcWindowResult,'buckets'> {
  readonly buckets: readonly FinancialScalarBucket[];
}

function bucketStart(time: number, unit: FinancialGroupingUnit, origin?: number): number {
  if (unit === 'month') {
    const date = new Date(time);
    date.setUTCDate(1);
    return date.setUTCHours(0, 0, 0, 0);
  }
  const span = interval[unit];
  const anchor = origin ?? (unit === 'week' ? 4 * day : 0);
  const remainder = ((time % span - anchor % span) % span + span) % span;
  return time - remainder;
}

function assertFinancialData(data: readonly unknown[]): void {
  if (!Array.isArray(data) || data.length > pointLimit) throw new RangeError('Financial grouping input limit');
}

function validateFinancialPoint(point: PlanFinancialPoint, previous: number, ids: Set<string>): void {
  if (!point || typeof point.id !== 'string' || !point.id || point.id.length > 64 || ids.has(point.id) ||
      !Number.isInteger(point.x) || Math.abs(point.x) > dateLimit || point.x <= previous) {
    throw new RangeError('Expected unique, ordered financial observations within the Date range');
  }
  ids.add(point.id);
  const {open, high, low, close, volume} = point;
  if (volume != null && (!Number.isFinite(volume) || volume < 0)) throw new RangeError('Invalid financial volume');
  if (open === null && high === null && low === null && close === null) return;
  if (open === null || high === null || low === null || close === null ||
      !Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close) ||
      high < Math.max(open, close) || low > Math.min(open, close)) throw new RangeError('Invalid OHLC observation');
}

function aggregateFinancialOhlc(
  data: readonly PlanFinancialPoint[],
  unit: FinancialGroupingUnit,
  ids?: Set<string>,
): readonly FinancialOhlcBucket[] {
  let previous = -Infinity;
  let start = -Infinity;
  let open: number | null = null, high: number | null = null, low: number | null = null;
  let close: number | null = null, volume: number | null = null;
  let sourceIds: string[] = [];
  const buckets: FinancialOhlcBucket[] = [];
  const finish = () => {
    if (!sourceIds.length) return;
    const point = Object.freeze({id: 'bucket:' + start, x: start, open, high, low, close, volume});
    buckets.push(Object.freeze({point, sourceIds: Object.freeze(sourceIds)}));
  };

  for (const point of data) {
    if (ids) {
      validateFinancialPoint(point, previous, ids);
      previous = point.x;
    }
    const time = bucketStart(point.x, unit);
    if (!Number.isFinite(time) || Math.abs(time) > dateLimit) throw new RangeError('Financial bucket outside Date range');
    if (time !== start) {
      finish();
      start = time;
      open = high = low = close = volume = null;
      sourceIds = [];
    }
    sourceIds.push(point.id);
    const {open: o, high: h, low: l, close: c, volume: amount} = point;
    if (o === null || h === null || l === null || c === null) continue;
    open ??= o;
    close = c;
    high = high === null ? h : Math.max(high,h);
    low = low === null ? l : Math.min(low,l);
    if (amount != null) {
      volume = (volume ?? 0) + amount;
      if (!Number.isFinite(volume)) throw new RangeError('Financial bucket volume overflow');
    }
  }
  finish();
  return Object.freeze(buckets);
}

/** UTC buckets with original IDs. Empty buckets are omitted. All-gap buckets remain gaps. */
export function groupFinancialOhlc(
  data: readonly PlanFinancialPoint[],
  unit: FinancialGroupingUnit,
): readonly FinancialOhlcBucket[] {
  if (unit !== 'month' && !Object.hasOwn(interval, unit)) throw new RangeError('Unsupported financial grouping unit');
  assertFinancialData(data);
  return aggregateFinancialOhlc(data, unit, new Set());
}

type GroupingTime = Pick<FinancialWindowPoint,'x'>;
function countBuckets(data: readonly GroupingTime[], unit: FinancialGroupingUnit, target: number, origin?: number): number {
  let count = 0, previous = -Infinity;
  for (const point of data) {
    const start = bucketStart(point.x, unit, origin);
    if (start === previous) continue;
    previous = start;
    if (++count > target) break;
  }
  return count;
}

function groupingWindow(options:FinancialOhlcWindowOptions) {
  if (!options || !Array.isArray(options.window) || options.window.length !== 2) throw new RangeError('Invalid financial grouping window');
  const [min, max] = options.window;
  if (!Number.isInteger(min) || !Number.isInteger(max) || Math.abs(min) > dateLimit || Math.abs(max) > dateLimit || min > max) {
    throw new RangeError('Invalid financial grouping window');
  }
  const {width, minPixelsPerGroup = 8} = options;
  if (!Number.isFinite(width) || width < 1 || width > 10_000 ||
      !Number.isFinite(minPixelsPerGroup) || minPixelsPerGroup < 1 || minPixelsPerGroup > 10_000) {
    throw new RangeError('Invalid financial grouping density');
  }
  return {window:Object.freeze([min,max] as const),targetBuckets:Math.max(1,Math.floor(width/minPixelsPerGroup))};
}

function chooseGrouping(data:readonly GroupingTime[], targetBuckets:number,origin?:number):FinancialGroupingUnit|null {
  if(data.length<=targetBuckets)return null;
  let unit:FinancialGroupingUnit|undefined;
  for(const candidate of groupingUnits){
    if(candidate==='month'&&origin!==undefined)break;
    const start=bucketStart(data[0]!.x,candidate,origin);
    if(!Number.isFinite(start)||Math.abs(start)>dateLimit)continue;
    unit=candidate;
    if(candidate==='month'||countBuckets(data,candidate,targetBuckets,origin)<=targetBuckets)break;
  }
  if(unit===undefined)throw new RangeError('Financial bucket outside Date range');
  return unit;
}

function visibleDomain(data:readonly GroupingTime[]) {
  return data.length?Object.freeze([data[0]!.x,data.at(-1)!.x] as const):null;
}

function groupingUnit(requested:FinancialOhlcWindowOptions['unit'],data:readonly GroupingTime[],target:number,origin?:number) {
  if(requested===undefined)return chooseGrouping(data,target,origin);
  if(requested==='none')return null;
  if(!groupingUnits.includes(requested))throw new RangeError('Unsupported financial grouping unit');
  return requested;
}

/** Group only the visible rows and choose the narrowest UTC unit that fits the plot. */
export function groupFinancialOhlcForWindow(
  data: readonly PlanFinancialPoint[],
  options: FinancialOhlcWindowOptions,
): FinancialOhlcWindowResult {
  assertFinancialData(data);
  const resolved=groupingWindow(options),[min,max]=resolved.window;
  const ids = new Set<string>(), visible: PlanFinancialPoint[] = [];
  let previous = -Infinity;
  for (const point of data) {
    validateFinancialPoint(point, previous, ids);
    previous = point.x;
    if (point.x >= min && point.x <= max) visible.push(point);
  }
  return groupVisibleOhlc(visible,resolved,options.unit);
}

/** Validate and own the source once. Window queries only visit matching observations. */
export function createFinancialOhlcGrouping(data:readonly PlanFinancialPoint[]):FinancialOhlcGrouping{
  assertFinancialData(data);
  const ids=new Set<string>();
  const points:PlanFinancialPoint[]=[];
  let previous=-Infinity;
  for(const point of data){
    validateFinancialPoint(point,previous,ids);
    previous=point.x;
    points.push(Object.freeze({...point}));
  }
  function boundary(timestamp:number,inclusive:boolean):number{
    let low=0,high=points.length;
    while(low<high){
      const mid=Math.floor((low+high)/2);
      const x=points[mid]!.x;
      if(x<timestamp||(inclusive&&x===timestamp))low=mid+1;
      else high=mid;
    }
    return low;
  }
  return Object.freeze({
    count:points.length,
    group(options:FinancialOhlcWindowOptions){
      const resolved=groupingWindow(options),[min,max]=resolved.window;
      const visible=points.slice(boundary(min,false),boundary(max,true));
      return groupVisibleOhlc(visible,resolved,options.unit);
    },
  });
}

function groupVisibleOhlc(visible:readonly PlanFinancialPoint[],{window,targetBuckets}:ReturnType<typeof groupingWindow>,requested:FinancialOhlcWindowOptions['unit']):FinancialOhlcWindowResult{
  const domain=visibleDomain(visible),unit=groupingUnit(requested,visible,targetBuckets);
  if (unit===null) {
    const buckets = Object.freeze(visible.map(point => Object.freeze({
      point: Object.freeze({...point}),
      sourceIds: Object.freeze([point.id]),
    })));
    return Object.freeze({window, visibleDomain:domain, unit, targetBuckets, fitsTarget: buckets.length<=targetBuckets, buckets});
  }
  const buckets = aggregateFinancialOhlc(visible, unit);
  return Object.freeze({window, visibleDomain:domain, unit, targetBuckets, fitsTarget: buckets.length <= targetBuckets, buckets});
}

function scalarGroup(rule:FinancialScalarGroupingRule) {
  let known=0,first=0,last=0,low=Infinity,high=-Infinity,scale=1,total=0,correction=0;
  const arithmetic=rule==='sum'||rule==='mean';
  return {
    add(value:number|null):void{
      if(value===null)return;
      if(known++===0)first=value;
      last=value;low=Math.min(low,value);high=Math.max(high,value);
      if(!arithmetic||value===0)return;
      const magnitude=Math.abs(value);
      const requiredScale=scale===1?Math.max(magnitude,Math.abs(total)):magnitude;
      if(requiredScale>scale&&(scale!==1||requiredScale>Number.MAX_VALUE/4)){
        const ratio=scale/requiredScale;
        total*=ratio;correction*=ratio;scale=requiredScale;
      }
      const next=value/scale,sum=total+next;
      correction+=Math.abs(total)>=Math.abs(next)?(total-sum)+next:(next-sum)+total;
      total=sum;
    },
    value():number|null{
      if(!known)return null;
      switch(rule){
        case 'first':return first;
        case 'last':return last;
        case 'minimum':return low;
        case 'maximum':return high;
        case 'sum':
        case 'mean':{
          const combined=total+correction;
          let normalized=rule==='mean'?combined/known:combined;
          if(rule==='mean'&&scale!==1)normalized=Math.max(-1,Math.min(1,normalized));
          const value=normalized*scale;
          if(!Number.isFinite(value))throw new RangeError('Financial scalar bucket overflow');
          return value;
        }
      }
    },
  };
}

/** Aggregate visible scalar observations by UTC bucket and preserve every contributing ID. */
export function groupFinancialScalarForWindow(
  data: readonly FinancialWindowPoint[],
  options: FinancialScalarGroupingOptions,
): FinancialScalarWindowResult {
  assertFinancialData(data);
  const {window,targetBuckets}=groupingWindow(options),[min,max]=window,{rule,origin}=options;
  if(!['first','last','minimum','maximum','sum','mean'].includes(rule))throw new RangeError('Invalid financial scalar grouping rule');
  if(origin!==undefined&&(!Number.isInteger(origin)||Math.abs(origin)>dateLimit||options.unit==='month'))throw new RangeError('Invalid financial grouping origin');
  const ids=new Set<string>(),visible:FinancialWindowPoint[]=[];
  let previous=-Infinity;
  for(const point of data){
    if(!point||typeof point.id!=='string'||!point.id||point.id.length>64||ids.has(point.id)||
      !Number.isInteger(point.x)||Math.abs(point.x)>dateLimit||point.x<=previous||point.value!==null&&!Number.isFinite(point.value)){
      throw new RangeError('Expected unique, ordered scalar observations within the Date range');
    }
    ids.add(point.id);previous=point.x;
    if(point.x>=min&&point.x<=max)visible.push(point);
  }
  const unit=groupingUnit(options.unit,visible,targetBuckets,origin);
  const buckets:FinancialScalarBucket[]=[];
  if(unit===null){
    for(const {id,x,value} of visible)buckets.push(Object.freeze({point:Object.freeze({id,x,value}),sourceIds:Object.freeze([id])}));
  }else{
    let start=-Infinity,group=scalarGroup(rule),ids:string[]=[];
    const finish=()=>{
      if(ids.length)buckets.push(Object.freeze({
        point:Object.freeze({id:'bucket:'+start,x:start,value:group.value()}),
        sourceIds:Object.freeze(ids),
      }));
    };
    for(const point of visible){
      const time=bucketStart(point.x,unit,origin);
      if(!Number.isFinite(time)||Math.abs(time)>dateLimit)throw new RangeError('Financial bucket outside Date range');
      if(time!==start){finish();start=time;ids=[];group=scalarGroup(rule);}
      ids.push(point.id);group.add(point.value);
    }
    finish();
  }
  return Object.freeze({window,visibleDomain:visibleDomain(visible),unit,targetBuckets,
    fitsTarget:buckets.length<=targetBuckets,buckets:Object.freeze(buckets)});
}
