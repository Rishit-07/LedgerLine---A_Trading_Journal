import test from 'node:test';
import assert from 'node:assert/strict';
import { eventRouter, shapeRoute, distanceKm } from '../src/event-router.js';

const feature = { properties: { distance: 4210.4, time: 612.2, legs: [{ steps: [
  { instruction: { text: 'Head north on MG Road' }, distance: 300, time: 40, from_index: 0 },
  { instruction: { text: 'Turn left onto 100 Feet Road' }, distance: 3910, time: 572, from_index: 1 }] }] },
  geometry: { type: 'MultiLineString', coordinates: [[[77.6, 12.97], [77.61, 12.98]], [[77.61, 12.98], [77.64, 12.97]]] } };
const from = { lat: 12.9716, lon: 77.5946 }, to = { lat: 12.9784, lon: 77.6408 };
const ok = (body) => async () => ({ ok: true, json: async () => body });

test('without a key it is off and never calls out', async () => {
  let called = false;
  const router = eventRouter({ env: {}, fetcher: async () => { called = true; } });
  assert.equal(router.enabled, false);
  await assert.rejects(router.route({ from, to }), (e) => e.status === 503);
  assert.equal(called, false);
});

test('a good answer is cut down to path, steps, distance and time', async () => {
  const urls = [];
  const router = eventRouter({ env: { EVENT_GEOAPIFY_KEY: 'k' }, fetcher: async (url, init) => { urls.push(String(url)); assert.equal(init.redirect, 'error'); return ok({ features: [feature] })(); } });
  const out = await router.route({ from, to, mode: 'walk' });
  assert.equal(out.meters, 4210); assert.equal(out.seconds, 612); assert.equal(out.mode, 'walk');
  assert.deepEqual(out.path[0], [12.97, 77.6]); assert.equal(out.path.length, 4);
  assert.equal(out.steps.length, 2); assert.deepEqual(out.steps.map((x) => x.at), [[12.97, 77.6], [12.98, 77.61]]); assert.match(out.estimate, /No live traffic/);
  assert.match(urls[0], /waypoints=12\.9716%2C77\.5946%7C12\.9784%2C77\.6408/); assert.match(urls[0], /mode=walk/);
  assert.ok(!JSON.stringify(out).includes('apiKey') && !JSON.stringify(out).includes('"k"'));
});

test('bad starting points, modes and far venues are refused before any request', async () => {
  let calls = 0;
  const router = eventRouter({ env: { EVENT_GEOAPIFY_KEY: 'k' }, fetcher: async () => { calls++; return ok({ features: [feature] })(); } });
  await assert.rejects(router.route({ from: { lat: 'x', lon: 1 }, to }), (e) => e.status === 400);
  await assert.rejects(router.route({ from, to: null }), (e) => e.status === 404);
  await assert.rejects(router.route({ from, to, mode: 'teleport' }), (e) => e.status === 400);
  await assert.rejects(router.route({ from: { lat: 28.6, lon: 77.2 }, to }), (e) => e.status === 422);
  assert.equal(calls, 0);
  assert.ok(distanceKm(from, to) < 6);
});

test('a failing or odd provider gives a calm error, never raw text or the key', async () => {
  for (const fetcher of [async () => ({ ok: false }), async () => { throw new Error('boom apiKey=k'); }, ok({ features: [] }), ok({ nope: 1 })]) {
    const router = eventRouter({ env: { EVENT_GEOAPIFY_KEY: 'k' }, fetcher });
    await assert.rejects(router.route({ from, to }), (e) => [404, 503].includes(e.status) && !/apiKey|boom/.test(e.message));
  }
});

test('shapeRoute drops bad points, caps long paths and long step text', () => {
  const many = { ...feature, geometry: { type: 'LineString', coordinates: Array.from({ length: 9000 }, (_, i) => [77 + i / 1e5, 12 + i / 1e5]) } };
  many.geometry.coordinates.push([999, 999]);
  many.properties = { ...feature.properties, legs: [{ steps: [{ instruction: { text: 'x'.repeat(900) }, distance: 1, time: 1 }] }] };
  const out = shapeRoute({ features: [many] });
  assert.ok(out.path.length <= 4001 && out.path.length > 2);
  assert.ok(out.path.every(([a, b]) => Math.abs(a) <= 85 && Math.abs(b) <= 180));
  assert.equal(out.steps[0].text.length, 200);
});
