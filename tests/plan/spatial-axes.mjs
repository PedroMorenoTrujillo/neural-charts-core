import assert from 'node:assert/strict';
import {planChart, projectSpatialChart} from '../../dist/plan.js';

const spec = {family:'scatter', title:'XYZ', axes:{x:{type:'linear'},y:{type:'linear'}},
  series:[{id:'a', name:'Samples', data:[{id:'p',x:10,y:15,z:0},{id:'q',x:20,y:25,z:80}]}]};
const plan = planChart(spec, {width:620,height:340});
assert.notEqual(plan.status, 'invalid', JSON.stringify(plan.diagnostic));
const original = plan.frame;
for (const projection of ['orthographic','perspective']) {
  for (const [rotation, tilt] of [[-28,27],[0,78],[45,32],[-45,32],[130,-36],[-150,12],[0,0]]) {
    for (const reversed of [true,false]) {
      const {space} = projectSpatialChart(original, spec, {camera:{rotation,tilt,projection},zAxis:{domain:[0,80],reversed}});
      assert.equal(space.labels.filter(l=>l.axis==='z').length,5);
      assert.ok(space.faces.filter(f=>f.kind==='wire').length>5);
      for (const {start,end,axis,normal} of space.axes) {
        const dx = end.x - start.x, dy = end.y - start.y;
        assert.ok(Math.abs(Math.hypot(normal.x,normal.y)-1)<1e-8);
        for (const tick of space.labels.filter(l=>l.axis===axis)) {
          assert.ok(Math.abs((tick.x-start.x)*dy-(tick.y-start.y)*dx)<1e-6);
        }
        if (axis==='z') {
          const ticks = space.labels.filter(l=>l.axis==='z');
          assert.equal(ticks[0].label,reversed?'80':'0');
          assert.ok(Math.hypot(start.x-ticks[0].x,start.y-ticks[0].y)<1e-6);
          assert.ok(Math.hypot(end.x-ticks.at(-1).x,end.y-ticks.at(-1).y)<1e-6);
        }
      }
    }
  }
}
const hidden = projectSpatialChart(original,spec,{frame:false,zAxis:{visible:false}}).space;
assert.equal(hidden.axes.some(item=>item.axis==='z'),false);
assert.equal(hidden.labels.some(item=>item.axis==='z'),false);
assert.equal(hidden.faces.length,0);
assert.equal(original.space,undefined);
