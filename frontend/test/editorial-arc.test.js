import test from 'node:test';
import assert from 'node:assert/strict';
import { workflowArcProgress, workflowCardPose, workflowScrollProgress } from '../src/pages/editorial-arc.js';

test('workflow arc follows entry scroll and remains bounded', () => {
  for (const [top, height] of [[64,768],[108,673]]) {
    assert.equal(workflowArcProgress(height,top,height),0);
    assert.equal(workflowArcProgress(top,top,height),2);
    const halfway = workflowArcProgress(top+(height-top)*.565,top,height);
    assert.ok(Math.abs(halfway-1)<1e-9);
  }
});

test('the focused card faces forward and side cards turn in opposite directions', () => {
  const lead = workflowCardPose(1,1);
  assert.equal(lead.x,0);
  assert.equal(Math.abs(lead.yaw),0);
  assert.equal(lead.light,1);
  const left=workflowCardPose(0,1),right=workflowCardPose(2,1);
  assert.equal(left.yaw,-right.yaw);
  assert.ok(left.depth<workflowCardPose(1,1).depth);
  assert.equal(left.scale,right.scale);
  assert.equal(left.x,-right.x);
  assert.ok(Math.abs(left.x)>23);
  assert.ok(workflowCardPose(0,0).depth>workflowCardPose(0,1.5).depth);
  assert.ok(workflowCardPose(2,1).x>workflowCardPose(2,1.7).x);
});


test('sticky workflow moves sideways over its reserved distance and reverses', () => {
  const nav = 108, runway = 320;
  const stops = [140, nav, nav - 80, nav - 160, nav - 240, nav - runway, nav - runway - 40];
  const poses = stops.map(top => workflowScrollProgress(top, nav, runway));
  assert.deepEqual(poses, [0,0,.5,1,1.5,2,2]);
  const x = poses.slice(1,6).map(p => workflowCardPose(1,p).x);
  assert.ok(x.every((value,i) => i===0 || value < x[i-1]));
  assert.deepEqual([...stops].reverse().map(top => workflowScrollProgress(top,nav,runway)), [...poses].reverse());
});
