import type {PlanPolynomialRegression,PlanPolynomialRegressionDegree,PlanRegressionModel} from '../public/regression-plan-types.js';
interface Pair{readonly x:number;readonly y:number;}
type Ready=Extract<PlanRegressionModel,{status:'ready'}>;
export type RegressionCalculation=Readonly<{status:'invalid';reason:string}>|Readonly<{status:'ok';summary:PlanRegressionModel;predict?:(x:number)=>number;criticalX?:readonly number[]}>;
class Sum{
  value=0;private correction=0;
  add(value:number):void{const next=value-this.correction,total=this.value+next;this.correction=(total-this.value)-next;this.value=total;}
}
/** Scaled, centred two-pass covariance; no sums of raw x² or raw x*y. */
export function describeRegression(sourceSeriesId:string,pairs:readonly Pair[],missingCount:number):RegressionCalculation{
  const counts={sourceSeriesId,fitSeriesId:'ols:'+sourceSeriesId,sampleCount:pairs.length,missingCount};
  if(pairs.length<2)return {status:'ok',summary:{...counts,status:'insufficient-data'}};
  const originX=pairs[0]!.x,originY=pairs[0]!.y;
  let minX=Infinity,maxX=-Infinity,xScale=0,yScale=0,xMagnitude=0,yMagnitude=0,shiftX=true,shiftY=true;
  for(const p of pairs){const dx=p.x-originX,dy=p.y-originY;minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);xMagnitude=Math.max(xMagnitude,Math.abs(p.x));yMagnitude=Math.max(yMagnitude,Math.abs(p.y));if(Number.isFinite(dx))xScale=Math.max(xScale,Math.abs(dx));else shiftX=false;if(Number.isFinite(dy))yScale=Math.max(yScale,Math.abs(dy));else shiftY=false;}
  if(minX===maxX)return {status:'ok',summary:{...counts,status:'constant-x'}};
  xScale=(shiftX?xScale:xMagnitude)||1;yScale=(shiftY?yScale:yMagnitude)||1;
  const normalizeX=(v:number)=>(shiftX?v-originX:v)/xScale,normalizeY=(v:number)=>(shiftY?v-originY:v)/yScale;
  const sumX=new Sum(),sumY=new Sum();for(const p of pairs){sumX.add(normalizeX(p.x));sumY.add(normalizeY(p.y));}
  const meanX=sumX.value/pairs.length,meanY=sumY.value/pairs.length,variance=new Sum(),covariance=new Sum(),totalResponse=new Sum();
  for(const p of pairs){const dx=normalizeX(p.x)-meanX,dy=normalizeY(p.y)-meanY;variance.add(dx*dx);covariance.add(dx*dy);totalResponse.add(dy*dy);}
  if(!(variance.value>0))return {status:'invalid',reason:'UNREPRESENTABLE_REGRESSION_VARIANCE'};
  const normalizedSlope=covariance.value/variance.value,yOrigin=shiftY?originY:0,xOrigin=shiftX?originX:0;
  const predict=(value:number)=>{const normalized=meanY+normalizedSlope*(normalizeX(value)-meanX),direct=yOrigin+normalized*yScale,scale=Math.max(Math.abs(yOrigin),yScale),estimated=Number.isFinite(direct)?direct:scale*(yOrigin/scale+normalized*(yScale/scale));return estimated===0?0:estimated;};
  const candidates=[normalizedSlope*(yScale/xScale),(normalizedSlope/xScale)*yScale,(normalizedSlope*yScale)/xScale];
  let slope=normalizedSlope===0?0:candidates.find(v=>Number.isFinite(v)&&v!==0);
  if(slope===undefined){const magnitude=Math.exp(Math.log(Math.abs(normalizedSlope))+Math.log(yScale)-Math.log(xScale));slope=Math.sign(normalizedSlope)*magnitude;}
  const offset=meanY-normalizedSlope*meanX,directIntercept=(yOrigin-slope*xOrigin)+offset*yScale,interceptScale=Math.max(Math.abs(yOrigin),Math.abs(xOrigin),yScale),intercept=Number.isFinite(directIntercept)?directIntercept:interceptScale*(yOrigin/interceptScale-slope*(xOrigin/interceptScale)+offset*(yScale/interceptScale));
  if(!Number.isFinite(slope)||normalizedSlope!==0&&slope===0||!Number.isFinite(intercept)||!Number.isFinite(predict(minX))||!Number.isFinite(predict(maxX)))return {status:'invalid',reason:'UNREPRESENTABLE_REGRESSION_MODEL'};
  const residual=new Sum();for(const p of pairs){const error=normalizeY(p.y)-(meanY+normalizedSlope*(normalizeX(p.x)-meanX));residual.add(error*error);}
  const rSquared=totalResponse.value===0?null:Math.max(0,Math.min(1,1-residual.value/totalResponse.value));
  const summary:Ready={...counts,status:'ready',slope:slope===0?0:slope,intercept:intercept===0?0:intercept,rSquared,minX,maxX};
  return {status:'ok',summary,predict};
}

function centre(min:number,max:number):readonly [number,number] {
  const origin=min/2+max/2;
  return [origin,Math.max(Math.abs(min-origin),Math.abs(max-origin))||1];
}

function evaluate(coefficients:readonly number[], x:number):number {
  let value=0;
  for(let i=coefficients.length-1;i>=0;i--)value=value*x+coefficients[i]!;
  return value;
}

/** Derivative roots in the scaled basis. Use the product of roots for the
 * second quadratic root to avoid cancellation when their magnitudes differ. */
function stationaryPoints(coefficients:readonly number[]):readonly number[] {
  const a=3*(coefficients[3]??0), b=2*coefficients[2]!, c=coefficients[1]!;
  if(a===0)return b===0?[]:[-c/b];
  const scale=Math.max(Math.abs(a),Math.abs(b),Math.abs(c)), A=a/scale, B=b/scale, C=c/scale;
  const discriminant=B*B-4*A*C;
  if(discriminant<0)return [];
  const q=-.5*(B+(B<0?-1:1)*Math.sqrt(discriminant));
  return q===0?[-B/(2*A)]:[q/A,C/q];
}

/** Streaming Givens QR on a scaled Vandermonde matrix. At most four columns
 * are retained and neither the normal equations nor raw powers are formed. */
export function describePolynomialRegression(sourceSeriesId:string,pairs:readonly Pair[],missingCount:number,degree:PlanPolynomialRegressionDegree):RegressionCalculation {
  const counts={sourceSeriesId,fitSeriesId:'ols:'+sourceSeriesId,sampleCount:pairs.length,missingCount};
  const unavailable=(status:'insufficient-data'|'constant-x'|'singular'):RegressionCalculation=>({status:'ok',summary:{...counts,status,degree}});
  const terms=degree+1;
  if(pairs.length<terms)return unavailable('insufficient-data');
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(const p of pairs){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);}
  if(minX===maxX)return unavailable('constant-x');
  const [xOrigin,xScale]=centre(minX,maxX), [yOrigin,yScale]=centre(minY,maxY);
  const matrix=Array.from({length:terms},()=>Array<number>(terms).fill(0));
  const rhs=Array<number>(terms).fill(0), row=Array<number>(terms).fill(0), response=new Sum();
  for(const p of pairs){
    const x=(p.x-xOrigin)/xScale;
    let remaining=(p.y-yOrigin)/yScale;
    response.add(remaining);
    row[0]=1;
    for(let i=1;i<terms;i++)row[i]=row[i-1]!*x;
    for(let i=0;i<terms;i++){
      if(row[i]===0)continue;
      const top=matrix[i]!, diagonal=top[i]!, norm=Math.hypot(diagonal,row[i]!);
      const cos=diagonal/norm, sin=row[i]!/norm;
      top[i]=norm;
      for(let j=i+1;j<terms;j++){
        const previous=top[j]!, next=row[j]!;
        top[j]=cos*previous+sin*next;
        row[j]=-sin*previous+cos*next;
      }
      const previous=rhs[i]!;
      rhs[i]=cos*previous+sin*remaining;
      remaining=-sin*previous+cos*remaining;
    }
  }
  const tolerance=64*Number.EPSILON*matrix[0]![0]!;
  const coefficients=Array<number>(terms).fill(0);
  for(let i=terms-1;i>=0;i--){
    const row=matrix[i]!, diagonal=row[i]!;
    if(diagonal<=tolerance)return unavailable('singular');
    let rhsValue=rhs[i]!;
    for(let j=i+1;j<terms;j++)rhsValue-=row[j]!*coefficients[j]!;
    coefficients[i]=rhsValue/diagonal;
  }
  const polynomial:PlanPolynomialRegression={degree,coefficients,xOrigin,xScale,yOrigin,yScale};
  const predict=(x:number)=>{
    const normalized=evaluate(coefficients,(x-xOrigin)/xScale), direct=yOrigin+normalized*yScale;
    const scale=Math.max(Math.abs(yOrigin),yScale);
    return Number.isFinite(direct)?direct:scale*(yOrigin/scale+normalized*(yScale/scale));
  };
  const criticalX=[...new Set(stationaryPoints(coefficients).filter(t=>t>-1&&t<1)
    .map(t=>xOrigin+xScale*t).filter(x=>x>minX&&x<maxX))].sort((a,b)=>a-b);
  if(![minX,...criticalX,maxX].every(x=>Number.isFinite(predict(x))))return {status:'invalid',reason:'UNREPRESENTABLE_REGRESSION_MODEL'};
  const mean=response.value/pairs.length, residual=new Sum(), total=new Sum();
  for(const p of pairs){
    const y=(p.y-yOrigin)/yScale, error=y-evaluate(coefficients,(p.x-xOrigin)/xScale);
    residual.add(error*error);
    total.add((y-mean)**2);
  }
  const rSquared=total.value===0?null:Math.max(0,Math.min(1,1-residual.value/total.value));
  return {status:'ok',summary:{...counts,status:'polynomial-ready',polynomial,rSquared,minX,maxX},predict,criticalX};
}
