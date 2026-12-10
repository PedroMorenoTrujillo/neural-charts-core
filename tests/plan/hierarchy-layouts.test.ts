import {describe, expect, it} from 'vitest';
import {planChart, type PlanHierarchyLayoutOptions, type PlanNodeGraphSpec} from '../../src/plan.js';

const nodes = ['lead', 'sales', 'engineering', 'sales-a', 'sales-b', 'dev-a', 'dev-b'].map(id => ({id, label: id}));
const links = [
  ['lead', 'sales'], ['lead', 'engineering'], ['sales', 'sales-a'], ['sales', 'sales-b'],
  ['engineering', 'dev-a'], ['engineering', 'dev-b'],
].map(([from, to], index) => ({id: 'link' + index, from: from!, to: to!}));
const org: PlanNodeGraphSpec = {family: 'organization', title: 'Departments', nodes, links};
const size = {width: 720, height: 420};

function frame(source: PlanNodeGraphSpec, hierarchy?: PlanHierarchyLayoutOptions) {
  const result = planChart(source, {...size, ...(hierarchy ? {hierarchy} : {})});
  if (result.status === 'invalid') throw new Error(JSON.stringify(result.diagnostic));
  return result.frame;
}

describe('Hierarchy node layouts', () => {
  it('stacks an organization parent’s children in a shared column and preserves row-style siblings', () => {
    const source: PlanNodeGraphSpec = {...org, nodes: nodes.map(node =>
      node.id === 'sales' ? {...node, childrenLayout: 'hanging' as const} : node)};
    const result = frame(source);
    const byId = new Map(result.observations.map(point => [point.id.pointId, point]));
    const a = byId.get('sales-a')!, b = byId.get('sales-b')!, c = byId.get('dev-a')!, d = byId.get('dev-b')!;
    expect(a.x).toBe(b.x);
    expect(a.y).toBeLessThan(b.y);
    expect(a.node?.depth).toBe(b.node?.depth);
    expect(c.y).toBe(d.y);
    expect(c.x).toBeLessThan(d.x);
    const boxes = result.series.flatMap(series => series.bars ?? []);
    for (const [index, box] of boxes.entries()) {
      expect(boxes.slice(index+1).some(other =>
        box.x < other.x+other.width && other.x < box.x+box.width &&
        box.y < other.y+other.height && other.y < box.y+box.height)).toBe(false);
    }
    const paths = result.series.find(series => series.id === 'links')!.commands!;
    const firstBox = boxes.find(box => box.pointId === 'sales-a')!;
    expect(paths.some(path => path.type === 'L' && path.x === firstBox.x && path.y === a.y)).toBe(true);
  });

  it('transposes hanging links and keeps shared children once with all source parents', () => {
    const source: PlanNodeGraphSpec = {...org, links: [...links, {id: 'shared', from: 'engineering', to: 'sales-a'}],
      nodes: nodes.map(node => node.id === 'lead' ? {...node, childrenLayout: 'row' as const} : node)};
    const result = frame(source, {organizationChildren: 'hanging', orientation: 'horizontal'});
    const a = result.observations.find(point => point.id.pointId === 'sales-a')!;
    const b = result.observations.find(point => point.id.pointId === 'sales-b')!;
    expect(result.observations.filter(point => point.id.pointId === 'sales-a')).toHaveLength(1);
    expect(a.node?.incoming).toBe(2);
    expect(a.y).toBe(b.y);
    expect(a.x).toBeLessThan(b.x);
    expect(result.series.find(series => series.id === 'links')?.commands?.length).toBeGreaterThan(30);
  });

  it('mixes box and circle tree nodes with matching hit shapes, labels and link anchors', () => {
    const source: PlanNodeGraphSpec = {...org, family: 'treegraph', nodes: nodes.map(node =>
      node.id === 'sales' ? {...node, shape: 'circle' as const} : node)};
    const result = frame(source, {treeNodes: 'box', orientation: 'horizontal'});
    const marks = result.series.find(series => series.id === 'nodes')!;
    expect(marks.bars?.map(bar => bar.pointId)).toHaveLength(nodes.length-1);
    expect(marks.circles?.map(circle => circle.pointId)).toEqual(['sales']);
    const box = marks.bars!.find(bar => bar.pointId === 'lead')!;
    const lead = result.observations.find(point => point.id.pointId === 'lead')!;
    expect(lead.hit?.type).toBe('polygon');
    expect(lead.node?.shape).toBe('box');
    expect(result.observations.find(point => point.id.pointId === 'sales')?.hit?.type).toBe('circle');
    expect(result.annotations?.find(annotation => annotation.box?.pointId === 'lead')).toMatchObject({x: lead.x, y: lead.y});
    expect(result.series.find(series => series.id === 'links')!.commands![0]).toMatchObject({
      type: 'M', x: box.x+box.width, y: lead.y,
    });
    expect(frame(source).series.find(series => series.id === 'nodes')?.bars).toBeUndefined();
  });

  it('validates options by graph family and keeps visible geometry finite after zoom', () => {
    expect(planChart(org, {...size, hierarchy: {treeNodes: 'box'}})).toMatchObject({
      status: 'invalid', diagnostic: {reason: 'TREE_NODE_SHAPE_REQUIRES_TREEGRAPH', path: 'options.hierarchy.treeNodes'},
    });
    const zoomed = planChart(org, {...size, hierarchy: {organizationChildren: 'hanging'},
      viewport: {axes: 'xy', value: {x: [.25, .75], y: [.25, .75]}}});
    if (zoomed.status === 'invalid') throw new Error(JSON.stringify(zoomed.diagnostic));
    expect(zoomed.frame.viewport?.displayed).toMatchObject({x: [.25, .75], y: [.25, .75]});
    expect(zoomed.frame.observations.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true);
  });
});
