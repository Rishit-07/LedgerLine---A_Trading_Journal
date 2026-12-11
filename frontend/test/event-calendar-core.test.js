import assert from 'node:assert/strict';
import test from 'node:test';
import { monthGrid, shiftMonth, timeState } from '../src/features/events/calendar-core.js';

test('month grid has six full weeks, starts on the chosen weekday and marks days outside the month', () => {
  const mon = monthGrid(2026, 11, 1); // December 2026 starts on a Tuesday
  assert.equal(mon.length, 6); assert.ok(mon.every((w) => w.length === 7));
  assert.equal(mon[0][0].key, '2026-11-30'); assert.equal(mon[0][0].inMonth, false);
  assert.equal(mon[0][1].key, '2026-12-01'); assert.equal(mon[0][1].inMonth, true);
  const sun = monthGrid(2026, 11, 7);
  assert.equal(sun[0][0].key, '2026-11-29'); assert.equal(sun[0][2].key, '2026-12-01');
  assert.equal(mon.flat().filter((d) => d.inMonth).length, 31);
  assert.equal(monthGrid(2028, 1, 1).flat().filter((d) => d.inMonth).length, 29);
});

test('months step across year ends in both directions', () => {
  assert.deepEqual(shiftMonth({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 0 }, -1), { year: 2025, month: 11 });
});

test('time state: live inside the event, soon within a day, nothing otherwise and nothing when cancelled', () => {
  const now = Date.parse('2026-12-11T10:00:00Z'), at = (h) => new Date(now + h * 36e5).toISOString();
  assert.deepEqual(timeState({ startsAt: at(-1), endsAt: at(1) }, now), { kind: 'live', text: 'Live now' });
  assert.equal(timeState({ startsAt: at(0.5), endsAt: at(2) }, now).text, 'Starts in 30 min');
  assert.equal(timeState({ startsAt: at(5), endsAt: at(7) }, now).text, 'Starts in 5 h');
  assert.equal(timeState({ startsAt: at(30), endsAt: at(32) }, now), null);
  assert.equal(timeState({ startsAt: at(-5), endsAt: at(-3) }, now), null);
  assert.equal(timeState({ startsAt: at(-1), endsAt: at(1), status: 'cancelled' }, now), null);
});
