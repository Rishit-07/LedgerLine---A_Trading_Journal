import test from 'node:test';
import assert from 'node:assert/strict';
import { eventRouter, shapeRoute, shapeTomTom, distanceKm } from '../src/event-router.js';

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

const tomtom = { routes: [{ summary: { lengthInMeters: 4210, travelTimeInSeconds: 900, trafficDelayInSeconds: 240 },
  legs: [{ points: [{ latitude: 12.9716, longitude: 77.5946 }, { latitude: 12.975, longitude: 77.61 }, { latitude: 12.978, longitude: 77.62 }, { latitude: 12.9784, longitude: 77.6408 }] }],
  guidance: { instructions: [
    { message: 'Head east on MG Road', pointIndex: 0, routeOffsetInMeters: 0, travelTimeInSeconds: 0 },
    { message: 'Turn left onto 100 Feet Road', pointIndex: 2, routeOffsetInMeters: 1500, travelTimeInSeconds: 400 }] },
  sections: [{ sectionType: 'TRAFFIC', simpleCategory: 'JAM', magnitudeOfDelay: 3, startPointIndex: 1, endPointIndex: 3 }, { sectionType: 'CARPOOL', startPointIndex: 0, endPointIndex: 1 }] }] };

test('a TomTom answer keeps the live delay, steps and slow stretches', () => {
  const out = shapeTomTom(tomtom);
  assert.equal(out.seconds, 900); assert.equal(out.delaySeconds, 240); assert.equal(out.live, true);
  assert.equal(out.path.length, 4); assert.deepEqual(out.steps.map((x) => x.meters), [1500, 2710]);
  assert.deepEqual(out.steps[1].at, [12.978, 77.62]);
  assert.deepEqual(out.traffic, [{ from: 1, to: 3, level: 3, kind: 'jam' }]);
  assert.equal(shapeTomTom({ routes: [] }), null);
});

test('with a TomTom key it asks TomTom with traffic on and never shows the key', async () => {
  let url = '';
  const router = eventRouter({ env: { EVENT_TOMTOM_KEY: 'secret-tt' }, fetcher: async (u) => { if (!url) url = u; return { ok: true, json: async () => tomtom }; } });
  assert.equal(router.live, true);
  const out = await router.route({ from, to, mode: 'drive' });
  assert.match(url, /api\.tomtom\.com\/routing\/1\/calculateRoute\/12\.9716,77\.5946:12\.9784,77\.6408/); assert.match(url, /traffic=true/);
  assert.ok(!JSON.stringify(out).includes('secret-tt')); assert.equal(out.live, true);
  const walk = await router.route({ from, to, mode: 'walk' }); assert.equal(walk.live, false);
});

import { shapeIncidents } from '../src/event-router.js';
test('incidents are kept only when they are on the route, in order along it', () => {
  const path = [[12.97, 77.59], [12.97, 77.62], [12.98, 77.64]];
  const data = { incidents: [
    { geometry: { type: 'Point', coordinates: [77.63, 12.9751] }, properties: { iconCategory: 9, magnitudeOfDelay: 2, delay: 120, events: [{ description: 'Road works' }] } },
    { geometry: { type: 'Point', coordinates: [77.60, 12.9701] }, properties: { iconCategory: 1, magnitudeOfDelay: 3, events: [{ description: 'Accident near Indiranagar' }] } },
    { geometry: { type: 'Point', coordinates: [77.60, 13.05] }, properties: { iconCategory: 8 } },
    { geometry: { type: 'Point', coordinates: [999, 999] }, properties: {} }] };
  const out = shapeIncidents(data, path);
  assert.deepEqual(out.map((x) => x.kind), ['accident', 'roadworks']);
  assert.equal(out[0].text, 'Accident near Indiranagar'); assert.equal(out[1].delaySeconds, 120);
  assert.deepEqual(shapeIncidents({}, path), []);
});

test('a failed incident lookup never breaks the route', async () => {
  const router = eventRouter({ env: { EVENT_TOMTOM_KEY: 'k' }, fetcher: async (u) => { if (u.includes('incidentDetails')) throw Error('down'); return { ok: true, json: async () => tomtom }; } });
  const out = await router.route({ from, to, mode: 'drive' });
  assert.deepEqual(out.incidents, []); assert.equal(out.seconds, 900);
});

test('alternatives come back with the fastest first and a road to tell them apart', async () => {
  const slow = JSON.parse(JSON.stringify(tomtom.routes[0])); slow.summary.travelTimeInSeconds = 1300; slow.guidance.instructions[0].street = 'Old Madras Road';
  const fast = JSON.parse(JSON.stringify(tomtom.routes[0])); fast.guidance.instructions[0].street = 'NH44';
  const out = shapeTomTom({ routes: [slow, fast] });
  assert.equal(out.seconds, 900); assert.equal(out.via, 'NH44');
  assert.equal(out.alternatives.length, 1); assert.equal(out.alternatives[0].seconds, 1300); assert.equal(out.alternatives[0].via, 'Old Madras Road');
});

test('jam stretches keep their shape so they can be drawn on the route', () => {
  const path = [[12.97, 77.59], [12.97, 77.62]];
  const out = shapeIncidents({ incidents: [{ geometry: { type: 'LineString', coordinates: [[77.60, 12.9701], [77.61, 12.9701]] }, properties: { iconCategory: 6, magnitudeOfDelay: 3, events: [{ description: 'Stationary traffic' }] } }] }, path);
  assert.equal(out[0].kind, 'jam'); assert.equal(out[0].shape.length, 2);
});

test('a jam on a parallel road is not drawn as if it were the route', () => {
  const path = [[12.97, 77.59], [12.97, 77.62]];
  const jam = { geometry: { type: 'LineString', coordinates: [[77.60, 12.9712], [77.61, 12.9712]] }, properties: { iconCategory: 6, magnitudeOfDelay: 3 } };
  const out = shapeIncidents({ incidents: [jam] }, path);
  assert.equal(out[0]?.shape, undefined);
});

import { shapeParking, shapeTimes } from '../src/event-router.js';
const clock = new Date('2026-12-20T10:00:00Z');

test('with a start time it says when to leave, from the predicted trip time plus a buffer', async () => {
  const urls = [];
  const router = eventRouter({ env: { EVENT_TOMTOM_KEY: 'k' }, fetcher: async (u) => { urls.push(u); return u.includes('departAt') ? { ok: true, json: async () => ({ routes: [{ summary: { travelTimeInSeconds: 1200 } }] }) } : { ok: true, json: async () => tomtom }; } });
  const out = await router.route({ from, to, mode: 'drive', arriveBy: '2026-12-20T18:00:00Z', now: clock });
  assert.equal(out.leave.basis, 'predicted'); assert.equal(out.leave.seconds, 1200);
  assert.equal(out.leave.by, '2026-12-20T17:30:00.000Z'); // 18:00 minus 20 min trip minus 10 min buffer
  assert.ok(urls.some((u) => /departAt=2026-12-20T17%3A/.test(u)));
});

test('no leave time for an event that already started or is more than two weeks away, and none for walking predictions', async () => {
  const router = eventRouter({ env: { EVENT_TOMTOM_KEY: 'k' }, fetcher: async () => ({ ok: true, json: async () => tomtom }) });
  assert.equal((await router.route({ from, to, mode: 'drive', arriveBy: '2026-12-19T10:00:00Z', now: clock })).leave, undefined);
  assert.equal((await router.route({ from, to, mode: 'drive', arriveBy: '2027-02-01T10:00:00Z', now: clock })).leave, undefined);
  const walk = await router.route({ from, to, mode: 'walk', arriveBy: '2026-12-20T18:00:00Z', now: clock });
  assert.equal(walk.leave.basis, 'typical');
});

test('parking comes back nearest first with only safe fields', async () => {
  const out = shapeParking({ results: [{ poi: { name: 'Far Lot' }, position: { lat: 12.98, lon: 77.64 }, dist: 400 }, { poi: { name: 'Near Garage' }, position: { lat: 12.9785, lon: 77.6405 }, dist: 80, address: { freeformAddress: 'MG Road' } }, { poi: { name: '' }, position: { lat: 1, lon: 1 } }, { poi: { name: 'Nowhere' }, position: {} }] });
  assert.deepEqual(out.map((x) => x.name), ['Near Garage', 'Far Lot']);
  const router = eventRouter({ env: { EVENT_GEOAPIFY_KEY: 'g' }, fetcher: async () => { throw Error('no'); } });
  return assert.rejects(router.parking(to), /not available/);
});

test('travel times map back to the right events and drop failed cells', async () => {
  const out = shapeTimes({ data: [{ originIndex: 0, destinationIndex: 0, routeSummary: { lengthInMeters: 9000, travelTimeInSeconds: 1080, trafficDelayInSeconds: 120 } }, { originIndex: 0, destinationIndex: 1, detailedError: { code: 'OUT_OF_REGION' } }] }, ['a', 'b']);
  assert.deepEqual(out, [{ slug: 'a', seconds: 1080, meters: 9000, delaySeconds: 120 }]);
  let body;
  const router = eventRouter({ env: { EVENT_TOMTOM_KEY: 'secret-k' }, fetcher: async (u, o) => { body = JSON.parse(o.body); return { ok: true, json: async () => ({ data: [{ originIndex: 0, destinationIndex: 0, routeSummary: { lengthInMeters: 5, travelTimeInSeconds: 60 } }] }) }; } });
  const res = await router.times({ from, targets: [{ slug: 'a', pin: to }, { slug: 'far', pin: { lat: 28.6, lon: 77.2 } }], mode: 'drive' });
  assert.equal(body.destinations.length, 1); assert.equal(body.options.traffic, 'live'); assert.deepEqual(res.times.map((x) => x.slug), ['a']);
  assert.ok(!JSON.stringify(res).includes('secret-k'));
});
