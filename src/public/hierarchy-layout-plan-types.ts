export type PlanTreeNodeShape = 'circle' | 'box';
export type PlanOrganizationChildrenLayout = 'row' | 'hanging';

export interface PlanHierarchyLayoutOptions {
  readonly orientation?: 'horizontal' | 'vertical';
  /** Default shape of Treegraph nodes. Defaults to circle. */
  readonly treeNodes?: PlanTreeNodeShape;
  /** Default arrangement of Organization children. Defaults to row. */
  readonly organizationChildren?: PlanOrganizationChildrenLayout;
}
