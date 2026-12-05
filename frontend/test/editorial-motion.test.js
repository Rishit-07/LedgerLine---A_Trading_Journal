import test from 'node:test';
import assert from 'node:assert/strict';
import { notebookPose, exhibitIsPlaying, sceneProgress, statText } from '../src/pages/editorial-motion.js';

test('the cover opens before the page turns, then the blue paper hands off to workflow', () => {
  const start=notebookPose(0), open=notebookPose(.62), turn=notebookPose(.82), end=notebookPose(1);
  assert.equal(Math.abs(start.cover),0); assert.equal(Math.abs(start.leaf),0);
  assert.equal(open.cover,-155); assert.equal(Math.abs(open.leaf),0); assert.equal(open.paper,0);
  assert.ok(turn.leaf<0 && turn.leaf>end.leaf && turn.paper>0);
  assert.equal(end.leaf,-146); assert.equal(end.paper,1);
  assert.ok(turn.paper < end.paper);
  assert.deepEqual(notebookPose(-.4),start); assert.deepEqual(notebookPose(1.7),end);
});

test('an exhibit starts in view and resets only after leaving it', () => {
  assert.equal(exhibitIsPlaying(false, .12), false);
  assert.equal(exhibitIsPlaying(false, .3), true);
  assert.equal(exhibitIsPlaying(true, .12), true);
  assert.equal(exhibitIsPlaying(true, 0), false);
});

test('count-up preserves the visible units and exact final precision', () => {
 const fmt={prefix:'+',suffix:'R',decimals:1};
 assert.equal(statText(14.6,0,fmt),'+0.0R');
 assert.equal(statText(14.6,.5,fmt),'+7.3R');
 assert.equal(statText(14.6,1.1,fmt),'+14.6R');
 assert.equal(statText(88,1,{suffix:'%'}),'88%');
});


test('the scroll scene holds, moves with scroll in both directions, and settles', () => {
  for (const [nav, height] of [[65, 768], [108, 673]]) {
    const middle = nav + (height - nav) * .58;
    const p = top => sceneProgress(top,nav,height);
    assert.equal(p(height),0);
    assert.ok(p(middle - 15) > p(middle) && p(middle) > p(middle + 15));
    assert.equal(p(nav),1);
    assert.ok(Math.abs(p(middle) - .5) < 1e-10);
  }
});

test('the public Trade Book turns its page before releasing the scroll stage', () => {
  const read = p => notebookPose(p, { longTurn: true });
  assert.equal(Math.abs(read(.55).leaf), 0);
  assert.ok(read(.7).leaf < 0 && read(.7).leaf > -90);
  assert.ok(read(.7).leafLift > 4);
  assert.equal(read(.9).leaf, -146);
  assert.equal(read(1).leaf, -146);
});
