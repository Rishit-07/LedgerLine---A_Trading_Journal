import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPoints, mapCards, project, chipRanges, formatDistance, formatDuration, validPin } from '../src/features/events/discover-map-points.js';

const ev = (o) => ({ format: 'in_person', city: 'Bengaluru', country: 'India', pin: { lat: 12.97, lon: 77.59 }, startsAt: '2026-12-19T05:30:00Z', slug: 'a', ...o });

test('exact venues stay exact and private venues share one city area', () => {
  const points = mapPoints([
    ev({ slug: 'a', venuePin: { lat: 12.978, lon: 77.64 } }),
    ev({ slug: 'b', startsAt: '2026-12-20T04:00:00Z' }),
    ev({ slug: 'c', startsAt: '2026-12-18T04:00:00Z' }),
    ev({ slug: 'online', format: 'online' }),
    ev({ slug: 'nopin', pin: null }),
  ]);
  assert.equal(points.length, 2);
  const area = points.find((p) => p.kind === 'area'), venue = points.find((p) => p.kind === 'venue');
  assert.deepEqual(area.events.map((e) => e.slug), ['c', 'b']);
  assert.deepEqual([venue.lat, venue.lon], [12.978, 77.64]);
  assert.deepEqual(mapCards(points).map((c) => c.event.slug), ['c', 'a', 'b']);
});

test('a private venue never gets an invented exact position', () => {
  const [p] = mapPoints([ev({ slug: 'x' }), ev({ slug: 'y' })]);
  assert.equal(p.kind, 'area'); assert.equal(p.events.length, 2);
  assert.deepEqual([p.lat, p.lon], [12.97, 77.59]);
});

test('bad pins are ignored', () => {
  assert.equal(validPin({ lat: 90, lon: 0 }), false); assert.equal(validPin({ lat: 'x', lon: 1 }), false); assert.equal(validPin(null), false);
  assert.equal(mapPoints([ev({ venuePin: { lat: 99, lon: 1 }, pin: null })]).length, 0);
});

test('project keeps shape, stays inside the box and centres a single point', () => {
  assert.deepEqual(project([{ lat: 1, lon: 1 }], 200, 100), [{ x: 100, y: 50 }]);
  const out = project([{ lat: 12.9, lon: 77.5 }, { lat: 13.0, lon: 77.7 }, { lat: 12.95, lon: 77.6 }], 300, 200, 20);
  for (const { x, y } of out) { assert.ok(x >= 19.9 && x <= 280.1); assert.ok(y >= 19.9 && y <= 180.1); }
  assert.ok(out[1].y < out[0].y, 'north is up');
  assert.deepEqual(project([], 10, 10), []);
});

test('time chips use the viewer’s calendar days', () => {
  const fri = new Date(2026, 11, 18, 10), sat = new Date(2026, 11, 19, 10), sun = new Date(2026, 11, 20, 10);
  assert.deepEqual(chipRanges(fri), { today: { from: '2026-12-18', through: '2026-12-18' }, weekend: { from: '2026-12-19', through: '2026-12-20' } });
  assert.deepEqual(chipRanges(sat).weekend, { from: '2026-12-19', through: '2026-12-20' });
  assert.deepEqual(chipRanges(sun).weekend, { from: '2026-12-20', through: '2026-12-20' });
  assert.deepEqual(chipRanges(new Date(2026, 11, 30, 9)).weekend, { from: '2027-01-02', through: '2027-01-03' });
});

test('distance and time read naturally', () => {
  assert.equal(formatDistance(180), '180 m'); assert.equal(formatDistance(4210), '4.2 km'); assert.equal(formatDistance(25400), '25 km');
  assert.equal(formatDuration(20), '1 min'); assert.equal(formatDuration(612), '10 min'); assert.equal(formatDuration(3900), '1 h 5 min'); assert.equal(formatDuration(7200), '2 h');
});
