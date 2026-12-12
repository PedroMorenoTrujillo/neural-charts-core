/** Camera angles in degrees. Zoom is relative to the fitted scene. */
export interface PlanSpaceCamera {
  readonly tilt?: number;
  readonly rotation?: number;
  readonly zoom?: number;
  readonly projection?: 'orthographic' | 'perspective';
  readonly distance?: number;
}

export interface PlanSpaceOptions {
  /** Omit the option for the regular 2D chart. */
  readonly mode?: 'volume' | 'surface' | 'wireframe' | 'matrix';
  readonly camera?: PlanSpaceCamera;
  /** Total depth as a fraction of the smaller plot dimension. */
  readonly depth?: number;
  /** Mark thickness as a fraction of its available depth. */
  readonly thickness?: number;
  readonly arrangement?: 'side-by-side' | 'depth';
  readonly columnShape?: 'prism' | 'cylinder';
  readonly frame?: boolean;
  readonly zAxis?: Readonly<{title?: string; domain?: readonly [number, number]; reversed?: boolean; visible?: boolean}>;
}

export interface PlanSpaceVector {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface PlanSpacePoint {
  readonly x: number;
  readonly y: number;
}

export interface PlanSpaceId {
  readonly seriesId: string;
  readonly pointId: string;
}

export interface PlanSpaceFace {
  readonly points: readonly PlanSpacePoint[];
  readonly color: string;
  readonly shade: number;
  readonly depth: number;
  readonly id?: PlanSpaceId;
  readonly kind: 'face' | 'wire';
}

export interface PlanSpaceMark extends PlanSpacePoint {
  readonly depth: number;
  readonly radius: number;
  readonly color: string;
  readonly id: PlanSpaceId;
}

export interface PlanSpaceLabel extends PlanSpacePoint {
  readonly label: string;
  readonly axis: 'x' | 'y' | 'z';
}

export interface PlanSpaceAxis {
  readonly axis: 'x' | 'y' | 'z';
  readonly start: PlanSpacePoint;
  readonly end: PlanSpacePoint;
  readonly normal: PlanSpacePoint;
}

export interface PlanSpaceFrame {
  /** Projected axis edges with outward unit normals for labels and titles. */
  readonly axes?: readonly PlanSpaceAxis[];
  readonly mode: NonNullable<PlanSpaceOptions['mode']>;
  readonly faces: readonly PlanSpaceFace[];
  readonly marks: readonly PlanSpaceMark[];
  readonly labels: readonly PlanSpaceLabel[];
}
