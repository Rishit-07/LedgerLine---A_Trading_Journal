import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceGuides } from '../../src/config/workspace-guides.js';
import { workspaceGuideTargets } from '../src/pages/workspace-guide-targets.js';
import { placeSpotlight } from '../src/pages/tour-spotlight-layout.js';

const mobile = {width:390,height:844};
const panel = {width:360,height:170};
const rect = (left,top,width,height)=>({left,top,right:left+width,bottom:top+height});

test('every workspace guide has a contextual target', () => {
  assert.deepEqual(Object.keys(workspaceGuideTargets).sort(), Object.keys(workspaceGuides).sort());
});
test('mobile places its callout beneath the target or above it near the bottom', () => {
  const above = placeSpotlight(rect(40,160,160,44),mobile,panel,true);
  assert.ok(above.y > above.hole.bottom);
  assert.ok(above.x >= 12 && above.x + panel.width <= mobile.width - 12);
  const below = placeSpotlight(rect(40,730,160,44),mobile,panel,true);
  assert.ok(below.y + panel.height < below.hole.top);
});
test('on a broad screen the callout sits beside the highlighted element', () => {
  const spot = placeSpotlight(rect(320,200,160,60),{width:1280,height:720},panel,false);
  assert.ok(spot.x > spot.hole.right);
});
test('retains the callout but clears the shade if the target scrolls offscreen', () => {
  assert.equal(placeSpotlight(rect(30,-150,100,40),mobile,panel,true).hole,null);
  assert.equal(placeSpotlight(null,mobile,panel,true).y,662);
});
test('the visual viewport and shorter available space constrain placement', () => {
  const spot = placeSpotlight(rect(80,190,200,130),{width:390,height:420,top:36,left:18},panel,true);
  assert.ok(spot.maxHeight > 100 && spot.maxHeight < panel.height);
  assert.equal(spot.y,48);
  assert.ok(spot.y + spot.maxHeight < spot.hole.top);
  assert.ok(spot.x >= 30);
});
