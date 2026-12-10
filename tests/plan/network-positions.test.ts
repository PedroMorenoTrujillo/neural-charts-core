import {strict as assert} from 'node:assert';
import {test} from 'vitest';
import {planChart, type PlanNetworkgraphSpec} from '../../dist/plan.js';

const graph: PlanNetworkgraphSpec = {
  family:'networkgraph', title:'Services',
  nodes:[
    {id:'a',label:'A',position:{x:.16,y:.2}},
    {id:'b',label:'B'},
    {id:'c',label:'C',position:{x:.8,y:.9}},
  ],
  links:[{id:'a-b',from:'a',to:'b'},{id:'b-c',from:'b',to:'c'}],
};
const size = {width:532,height:428};

test('pinned nodes use exact world positions independent of simulation iterations', () => {
  const layouts = [0, 40, 160].map(networkIterations => planChart({...graph,networkIterations},size));
  for (const result of layouts) {
    assert.equal(result.status,'ok');
    const points = result.frame.observations;
    assert.deepEqual(points.map(p => p.id.pointId),['a','b','c']);
    assert.deepEqual(points.map(p => p.value),[1,2,1]);
    assert.ok(Math.hypot(points[0]!.x - 96, points[0]!.y - 94) < 1e-10);
    assert.ok(Math.hypot(points[2]!.x - 416, points[2]!.y - 374) < 1e-10);
  }
  assert.notDeepEqual(layouts[0],layouts[1]);
  assert.deepEqual(planChart(graph,{...size,transposeCartesian:false}),planChart(graph,size));
});

test('rejects invalid anchors and iteration counts', () => {
  for (const networkIterations of [-1, 161, .5]) assert.equal(planChart({...graph,networkIterations},size).status,'invalid');
  for (const position of [{x:-1,y:0},{x:0,y:Infinity},{x:.16,y:.2}]) {
    const nodes = graph.nodes.map(node => node.id === 'b' ? {...node,position} : node);
    assert.equal(planChart({...graph,nodes},size).status,'invalid');
  }
});

test('declared layers hold stage positions when nodes or groups are hidden', () => {
  const layered:PlanNetworkgraphSpec={...graph,groups:[{id:'one',label:'One'},{id:'two',label:'Two'}],nodes:[
    {id:'a',label:'A',groupId:'one',layer:0},{id:'b',label:'B',groupId:'one',layer:0},
    {id:'c',label:'C',groupId:'two',layer:9},
  ]};
  const full=planChart(layered,size), subset=planChart(layered,{...size,hiddenSeriesIds:['two']});
  assert.equal(full.status,'ok');assert.equal(subset.status,'ok');
  const [a,b,c]=full.frame.observations;
  assert.equal(a?.x,b?.x);assert.notEqual(a?.x,c?.x);assert.notEqual(a?.y,b?.y);
  assert.deepEqual(subset.frame.observations.map(p=>[p.x,p.y]),[[a?.x,a?.y],[b?.x,b?.y]]);
  const nodes=layered.nodes.map(node=>node.id==='b'?{...node,position:{x:.5,y:.5}}:node);
  assert.equal(planChart({...layered,nodes},size).status,'invalid');
});
