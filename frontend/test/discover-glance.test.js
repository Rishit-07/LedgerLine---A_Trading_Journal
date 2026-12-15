import test from 'node:test';
import assert from 'node:assert/strict';
import { glanceStats } from '../src/features/events/discover-glance.js';

const now = new Date(2026, 11, 15, 10, 0);
const at = (d, h = 12) => new Date(2026, 11, d, h).toISOString();
const ev = (slug, d, o = {}) => ({ slug, startsAt: at(d), format: 'in_person', city: 'Bengaluru', country: 'India', ...o });

test('counts events per day for the next seven days', () => {
  const s = glanceStats([ev('a', 15), ev('b', 16), ev('c', 16), ev('far', 30)], now);
  assert.equal(s.strip.length, 7);
  assert.deepEqual(s.strip.map((d) => d.count), [1, 2, 0, 0, 0, 0, 0]);
});

test('busiest cities count in-person events only, most first', () => {
  const s = glanceStats([ev('a', 15), ev('b', 16), ev('c', 16, { city: 'Delhi' }), ev('o', 16, { format: 'online' })], now);
  assert.deepEqual(s.cities.map((c) => [c.name, c.count]), [['Bengaluru, India', 2], ['Delhi, India', 1]]);
});
