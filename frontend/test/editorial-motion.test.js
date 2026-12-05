import test from 'node:test';
import assert from 'node:assert/strict';
import { notebookPose, pendulumAngle, statText } from '../src/pages/editorial-motion.js';

test('the cover opens before the page turns, then the blue paper hands off to workflow', () => {
  const start=notebookPose(0), open=notebookPose(.62), turn=notebookPose(.82), end=notebookPose(1);
  assert.equal(Math.abs(start.cover),0); assert.equal(Math.abs(start.leaf),0);
  assert.equal(open.cover,-155); assert.equal(Math.abs(open.leaf),0); assert.equal(open.paper,0);
  assert.ok(turn.leaf<0 && turn.leaf>end.leaf && turn.paper>0);
  assert.equal(end.leaf,-146);
  assert.deepEqual(notebookPose(-.4),start); assert.deepEqual(notebookPose(1.7),end);
});

test('the pendulum reverses direction and comes back to rest', () => {
  assert.equal(Math.abs(pendulumAngle(0)),0);
  assert.ok(pendulumAngle(.3)<0); assert.ok(pendulumAngle(.83)>0);
  assert.ok(Math.abs(pendulumAngle(3.9))<Math.abs(pendulumAngle(.3)));
  assert.equal(pendulumAngle(4.4),0);
});

test('count-up preserves the visible units and exact final precision', () => {
 const fmt={prefix:'+',suffix:'R',decimals:1};
 assert.equal(statText(14.6,0,fmt),'+0.0R');
 assert.equal(statText(14.6,.5,fmt),'+7.3R');
 assert.equal(statText(14.6,1.1,fmt),'+14.6R');
 assert.equal(statText(88,1,{suffix:'%'}),'88%');
});
