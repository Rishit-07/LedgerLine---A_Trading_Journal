import assert from 'node:assert/strict';
import test from 'node:test';
import { dashboardMonthResult } from '../src/pages/dashboard-overview.js';

test('monthly result retains its sign and applies the matching tone', () => {
  for (const [amount, value, tone] of [[12.5, '+12.5R', 'positive'], [-3.25, '-3.25R', 'negative'], [0, '0R', 'neutral'], [-0, '0R', 'neutral'], [0.00001, '0R', 'neutral'], [-0.00001, '0R', 'neutral']]) {
    const result = dashboardMonthResult(amount);
    assert.equal(result.value, value);
    assert.equal(result.tone, tone);
    assert.match(result.note, /closed trades/);
  }
});

test('no monthly result keeps a neutral empty state, distinct from break-even', () => {
  for (const amount of [null, undefined, NaN, Infinity]) {
    assert.deepEqual(dashboardMonthResult(amount), { value: '—', tone: 'neutral', note: 'No closed trades this month.' });
  }
});
