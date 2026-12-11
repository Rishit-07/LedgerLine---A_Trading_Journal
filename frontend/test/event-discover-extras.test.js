import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverResults } from '../src/features/events/discover-filters.js';

test('discover can show only followed hosts and saved events', () => {
  const events = [{ title: 'A', following: true, saved: false }, { title: 'B', following: false, saved: true }, { title: 'C' }];
  assert.deepEqual(discoverResults(events, { following: true }).map((e) => e.title), ['A']);
  assert.deepEqual(discoverResults(events, { saved: true }).map((e) => e.title), ['B']);
  assert.equal(discoverResults(events, {}).length, 3);
});
