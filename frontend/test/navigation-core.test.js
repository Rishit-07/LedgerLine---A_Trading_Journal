import test from 'node:test';
import assert from 'node:assert/strict';
import { pathLengths, snap, progress, stepPositions, turnIcon, meters } from '../src/features/events/navigation-core.js';

// A straight road going north, about 2.2 km, then east about 1.1 km.
const path = [[12.00, 77.00], [12.01, 77.00], [12.02, 77.00], [12.02, 77.01]];
const route = { path, seconds: 600, steps: [
  { text: 'Head north', at: path[0] }, { text: 'Turn right', at: path[2] }, { text: 'Arrive', at: path[3] }] };
const cum = pathLengths(path), at = stepPositions(route, cum);

test('path lengths and step positions grow along the road', () => {
  assert.ok(Math.abs(cum[3] - (meters(path[0], path[2]) + meters(path[2], path[3]))) < 1);
  assert.deepEqual(at.map(Math.round), [0, Math.round(cum[2]), Math.round(cum[3])]);
});

test('a position on the road is on route and counts down the distance left', () => {
  const p = progress(route, cum, at, [12.005, 77.0]);
  assert.equal(p.offRoute, false); assert.equal(p.step, 0);
  assert.ok(Math.abs(p.metersLeft - (cum[3] - 556)) < 15);
  assert.ok(p.secondsLeft > 0 && p.secondsLeft < 600);
});

test('after the corner the next step is current', () => {
  assert.equal(progress(route, cum, at, [12.0205, 77.003]).step, 1);
});

test('far from the road is off route, and the end is arrival', () => {
  assert.equal(progress(route, cum, at, [12.005, 77.01]).offRoute, true);
  assert.equal(progress(route, cum, at, [12.02, 77.0099]).arrived, true);
  assert.equal(snap(path, cum, [12.01, 77.0]).off < 1, true);
});

test('turn arrows come from the wording', () => {
  assert.equal(turnIcon('Turn left onto X'), 'back'); assert.equal(turnIcon('Turn right'), 'forward');
  assert.equal(turnIcon('You have arrived'), 'pin'); assert.equal(turnIcon('Continue'), 'up');
});

import { spokenDistance, duePrompts } from '../src/features/events/navigation-core.js';
test('distances are said the way people say them', () => {
  assert.equal(spokenDistance(280), '300 metres'); assert.equal(spokenDistance(42), '40 metres');
  assert.equal(spokenDistance(1000), '1 kilometre'); assert.equal(spokenDistance(2700), '2.7 kilometres');
});
test('a turn is announced once ahead and once at the corner, never while off route', () => {
  const said = new Set();
  const g = (toNext, over = {}) => ({ step: 0, toNext, offRoute: false, ...over });
  assert.deepEqual(duePrompts(route, g(900), said), []);
  assert.deepEqual(duePrompts(route, g(290), said), ['In 300 metres, Turn right']);
  assert.deepEqual(duePrompts(route, g(250), said), []);
  assert.deepEqual(duePrompts(route, g(40), said), ['Turn right']);
  assert.deepEqual(duePrompts(route, g(30), said), []);
  assert.deepEqual(duePrompts(route, g(10, { offRoute: true }), new Set()), []);
});
