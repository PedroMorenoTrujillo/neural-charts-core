export interface PlanColumnPlacementSeries {
  readonly id:string;
  /** Visual width in logical pixels, bounded by the category band. */
  readonly width?:number;
  /** Signed displacement from the slot center, in fractions of the category band. */
  readonly offset?:number;
}

export interface PlanColumnPlacement {
  /** Overlay shares one center. Grouped keeps the original separate slots. */
  readonly grouping?:'grouped'|'overlay';
  readonly series?:readonly PlanColumnPlacementSeries[];
}
