import test from 'node:test';
import assert from 'node:assert/strict';
import { logoSquares, pushFrom, springRemaining } from '../src/pages/particle-hero.js';

test('the scatter is reproducible and keeps settled squares in the artwork', () => {
  const points = logoSquares();
  assert.ok(points.length > 300 && points.length < 520);
  assert.deepEqual(points, logoSquares());
  assert.ok(points.every(p => p.x > 170 && p.x < 540 && p.y > 50 && p.y < 410
    && p.sx >= 30 && p.sx <= 674 && p.sy >= 18 && p.sy <= 442));
  assert.equal(new Set(points.map(p => p.shade)).size, 4);
});

test('the spring overshoots gently then stops at rest', () => {
  assert.equal(springRemaining(0), 1);
  assert.ok(springRemaining(.32) < 0);
  assert.ok(Math.abs(springRemaining(1)) < .03);
  assert.equal(springRemaining(1.8), 0);
});

test('the pointer only repels nearby elements and handles exact overlap', () => {
  const pointer = {x:0,y:0};
  assert.deepEqual(pushFrom(0,0,pointer,20,1),[0,0]);
  assert.deepEqual(pushFrom(100,0,pointer,20,1),[100,0]);
  assert.deepEqual(pushFrom(5,0,pointer,20,.5),[12.5,0]);
  assert.deepEqual(pushFrom(5,0,null,20,.5),[5,0]);
});
