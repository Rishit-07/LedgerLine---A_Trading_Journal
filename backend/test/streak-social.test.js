import assert from 'node:assert/strict';
import test from 'node:test';
import { battleStrip, pairStats } from '../src/streak-social.js';

const rows = (days, kind = 'trade') => days.map((day) => ({ day, kind }));

test('a shared streak grows only on days both people kept their rules', () => {
  const me = rows(['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30']);
  const friend = rows(['2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30']);
  assert.equal(pairStats(me, friend, '2026-11-30').shared, 4);
  assert.equal(pairStats(me, friend, '2026-11-30').theirsToday, true);
});

test('today does not break a shared streak until the day is over', () => {
  const me = rows(['2026-11-28', '2026-11-29']);
  const friend = rows(['2026-11-28', '2026-11-29']);
  const s = pairStats(me, friend, '2026-11-30');
  assert.equal(s.shared, 2);
  assert.equal(s.mineToday, false);
});

test('a missed day by one person resets it, a rest day only pauses it', () => {
  const me = rows(['2026-11-26', '2026-11-27', '2026-11-29', '2026-11-30']);
  const friend = rows(['2026-11-26', '2026-11-27', '2026-11-30']);
  assert.equal(pairStats(me, friend, '2026-11-30').shared, 1);
  const rest = [...rows(['2026-11-26', '2026-11-27', '2026-11-30']), { day: '2026-11-28', kind: 'rest' }, { day: '2026-11-29', kind: 'rest' }];
  assert.equal(pairStats(rest, rows(['2026-11-26', '2026-11-27', '2026-11-30']).concat(rows(['2026-11-28', '2026-11-29'], 'rest')), '2026-11-30').shared, 3);
});

test('weekly and monthly counts only count kept days', () => {
  const s = pairStats(rows(['2026-11-02', '2026-11-30']), rows(['2026-11-30']), '2026-11-30');
  assert.deepEqual(s.week, { mine: 1, theirs: 1 });
  assert.deepEqual(s.month, { mine: 2, theirs: 1 });
});

test('battle strips show kept, missed and still to come', () => {
  assert.deepEqual(battleStrip(rows(['2026-11-28', '2026-11-30']), '2026-11-28', 5, '2026-11-30'), [true, false, true, null, null]);
  assert.deepEqual(battleStrip([], '2026-11-30', 3, '2026-11-30'), [null, null, null]);
});
