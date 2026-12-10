import type {PlanScatterSpec} from './plan-types.js';
/** Original XY samples; ordinary least squares is derived without extrapolation. */
export type PlanRegressionDegree=1|2|3;
export type PlanRegressionDegrees=readonly [PlanRegressionDegree,...PlanRegressionDegree[]];
export type PlanRegressionSpec=Omit<PlanScatterSpec,'family'|'jitter'>&Readonly<{family:'regression'}>&(
  | Readonly<{regressionDegree?:PlanRegressionDegree;regressionDegrees?:never}>
  | Readonly<{regressionDegree?:never;regressionDegrees:PlanRegressionDegrees}>
);
export type PlanPolynomialRegressionDegree=Exclude<PlanRegressionDegree,1>;
interface RegressionCounts{
  readonly sourceSeriesId:string;readonly fitSeriesId:string;readonly sampleCount:number;readonly missingCount:number;
  /** Model degree supplied through the comparison list, when present. */
  readonly fitDegree?:PlanRegressionDegree;
}
export interface PlanPolynomialRegression {
  readonly degree:PlanPolynomialRegressionDegree;
  /** Ascending powers of t = (x - xOrigin) / xScale. Prediction is yOrigin + yScale × P(t). */
  readonly coefficients:readonly number[];
  readonly xOrigin:number;readonly xScale:number;readonly yOrigin:number;readonly yScale:number;
}
export type PlanRegressionModel=RegressionCounts&(
  | Readonly<{status:'ready';slope:number;intercept:number;rSquared:number|null;minX:number;maxX:number}>
  | Readonly<{status:'polynomial-ready';polynomial:PlanPolynomialRegression;rSquared:number|null;minX:number;maxX:number}>
  | Readonly<{status:'insufficient-data'|'constant-x';degree?:PlanPolynomialRegressionDegree}>
  | Readonly<{status:'singular';degree:PlanPolynomialRegressionDegree}>
);
export interface PlanRegressionValue{
  readonly type:'sample'|'fit';readonly modelId:string;
  /** Degree of the derived observation in comparison mode. Source samples have no degree. */
  readonly fitDegree?:PlanRegressionDegree;
}
export interface PlanRegressionLayout{
  readonly method:'ordinary-least-squares';
  readonly degree?:PlanPolynomialRegressionDegree;
  readonly degrees?:PlanRegressionDegrees;
  readonly models:readonly PlanRegressionModel[];
}
