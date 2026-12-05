import test from 'node:test';
import assert from 'node:assert/strict';
import { workflowArcProgress, workflowCardPose } from '../src/pages/editorial-arc.js';

test('workflow arc follows entry scroll and remains bounded', () => {
  for (const [top, height] of [[64,768],[108,673]]) {
    assert.equal(workflowArcProgress(height,top,height),0);
    assert.equal(workflowArcProgress(top,top,height),2);
    const halfway = workflowArcProgress(top+(height-top)*.565,top,height);
    assert.ok(Math.abs(halfway-1)<1e-9);
  }
});

test('the focused card faces forward and side cards turn in opposite directions', () => {
  assert.deepEqual(workflowCardPose(1,1),{yaw:-0,height:0,depth:16,scale:1});
  const left=workflowCardPose(0,1),right=workflowCardPose(2,1);
  assert.equal(left.yaw,-right.yaw);
  assert.ok(left.depth<workflowCardPose(1,1).depth);
  assert.equal(left.scale,right.scale);
});
