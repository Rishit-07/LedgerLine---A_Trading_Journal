import test from 'node:test';
import assert from 'node:assert/strict';
import { nightOpacity, sunVector } from '../src/features/events/globe-core.js';

test('twilight dims gradually and preserves geographic features after sunset', () => {
  assert.equal(nightOpacity(1), 0);
  assert.equal(nightOpacity(-1), 0.49);
  assert.ok(nightOpacity(-0.15) > nightOpacity(0));
  assert.ok(nightOpacity(0) > nightOpacity(0.1));
  assert.ok(nightOpacity(0.1) > 0);
});
test('moving the globe rotates its sun direction without changing intensity', () => {
  const sun = { lon: 95, lat: 18 };
  const near = sunVector(sun, sun), far = sunVector({lon:-85,lat:-18}, sun);
  assert.ok(near[2] > 0.9999);
  assert.ok(far[2] < -0.9999);
  assert.ok(Math.abs(Math.hypot(...near) - 1) < 1e-8);
});
