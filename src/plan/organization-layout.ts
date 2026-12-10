import type {PlanOrganizationChildrenLayout} from '../public/hierarchy-layout-plan-types.js';

/**
 * Allocate separate column intervals to row siblings and separate row
 * intervals to hanging siblings. The first incoming parent owns placement
 * of shared children. All incoming links remain available for routing.
 */
export function organizationTracks(
  order: readonly string[],
  incoming: ReadonlyMap<string, readonly string[]>,
  outgoing: ReadonlyMap<string, readonly string[]>,
  childLayout: (id: string) => PlanOrganizationChildrenLayout,
) {
  const children = new Map(order.map(id => [id, outgoing.get(id)!.filter(child => incoming.get(child)![0] === id)]));
  const branches = new Map<string, {width: number; height: number; hanging: boolean}>();
  const hangingParents = new Map<string, string>();
  for (let index = order.length - 1; index >= 0; index--) {
    const id = order[index]!, childIds = children.get(id)!;
    const hanging = childLayout(id) === 'hanging' && childIds.length > 1;
    let width = 0, height = 0;
    for (const child of childIds) {
      const branch = branches.get(child)!;
      if (hanging) {
        width = Math.max(width, branch.width);
        height += branch.height;
        hangingParents.set(child, id);
      } else {
        width += branch.width;
        height = Math.max(height, branch.height);
      }
    }
    branches.set(id, {width: Math.max(1, width), height: height + 1, hanging});
  }
  if (!hangingParents.size) return undefined;

  const roots = order.filter(id => !incoming.get(id)!.length);
  let lanes = 0, ranks = 0;
  const queue = roots.map(id => {
    const branch = branches.get(id)!;
    const entry = {id, left: lanes, rank: 0};
    lanes += branch.width;
    ranks = Math.max(ranks, branch.height);
    return entry;
  });
  const positions = new Map<string, {x: number; y: number}>();
  const layoutRanks = new Map<string, number>();
  for (let index = 0; index < queue.length; index++) {
    const {id, left, rank} = queue[index]!, branch = branches.get(id)!;
    positions.set(id, {x: (left + branch.width / 2) / lanes, y: (rank + .5) / ranks});
    layoutRanks.set(id, rank);
    let nextLeft = left, nextRank = rank + 1;
    for (const child of children.get(id)!) {
      const childBranch = branches.get(child)!;
      if (branch.hanging) {
        queue.push({id: child, left: left + (branch.width - childBranch.width) / 2, rank: nextRank});
        nextRank += childBranch.height;
      } else {
        queue.push({id: child, left: nextLeft, rank: rank + 1});
        nextLeft += childBranch.width;
      }
    }
  }
  return {positions, layoutRanks, hangingParents, lanes, ranks};
}
