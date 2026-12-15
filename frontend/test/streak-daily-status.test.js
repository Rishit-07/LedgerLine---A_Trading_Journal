import test from 'node:test';
import assert from 'node:assert/strict';
import {isStreakDayPending,pendingStreakCopy} from '../src/features/streak/daily-status.js';

test('streak pending uses the server day and explicit incomplete state', () => {
  const pending = {today:'2026-12-15', todayCounted:false, marketClosedToday:false};
  assert.equal(isStreakDayPending({...pending, current:52}), true);
  assert.equal(isStreakDayPending({...pending, current:0}), true);
  assert.equal(isStreakDayPending({...pending, todayCounted:true}), false);
  assert.equal(isStreakDayPending({...pending, marketClosedToday:true}), false);
  assert.equal(isStreakDayPending({...pending, today:undefined}), false);
  assert.equal(isStreakDayPending({}), false);
});

test('unfinished streak copy distinguishes keeping and starting a streak', () => {
  const pending = {today:'2026-12-15', todayCounted:false, marketClosedToday:false};
  assert.equal(pendingStreakCopy({...pending,current:52}), 'Journal a trade today to keep your streak alive.');
  assert.equal(pendingStreakCopy({...pending,current:0}), 'Journal a trade today to start your streak.');
  assert.equal(pendingStreakCopy({...pending,todayCounted:true}), '');
  assert.equal(pendingStreakCopy({...pending,marketClosedToday:true}), '');
});
