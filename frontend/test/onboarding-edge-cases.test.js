import test from 'node:test';
import assert from 'node:assert/strict';
import { onboardingState, loadOnboardingDraft, saveOnboardingDraft, clearOnboardingDraft } from '../src/pages/onboarding-state.js';

const memory = () => {
  const map = new Map();
  return { setItem: (key, value) => map.set(key, value), getItem: key => map.get(key), removeItem: key => map.delete(key) };
};

test('onboarding resume honors completed server steps and required phone verification', () => {
  const profile = { displayName: 'Trader', step: 4, markets: ['forex'], requirePhoneOtp: true };
  assert.equal(onboardingState(profile, false).step, 1);
  assert.equal(onboardingState(profile, true).step, 4);
  assert.equal(onboardingState({ ...profile, step: 3 }, true).step, 3);
});

test('incomplete or malformed server state cannot make the wizard render null, undefined or NaN', () => {
  const state = onboardingState({ displayName: null, step: 9, markets: { value: 1 }, risk: NaN, loss: '2', trades: 1 }, true);
  assert.equal(state.step, 1);
  assert.equal(state.displayName, '');
  assert.deepEqual(state.markets, []);
  assert.deepEqual(state.values, { risk: 1, loss: 2, trades: 3 });
  assert.equal(onboardingState({ displayName: 'Trader', step: 4 }, true).step, 2);
});

test('only this user’s unfinished market selection comes back after leaving', () => {
  const storage = memory();
  const server = onboardingState({ displayName: 'Trader', step: 2 }, true);
  saveOnboardingDraft(storage, 'one', 2, { markets: ['crypto', 'futures', 'anything-else', 'crypto'], contactPhone: 'not stored' }, server);
  assert.deepEqual(loadOnboardingDraft(storage, 'one', server), { markets: ['crypto', 'futures'] });
  assert.deepEqual(loadOnboardingDraft(storage, 'two', server), {});
  assert.doesNotMatch(storage.getItem('ledgerline:onboarding-draft:one'), /contactPhone/);
  assert.deepEqual(loadOnboardingDraft(storage, 'one', { ...server, step: 3 }), {});
  clearOnboardingDraft(storage, 'one', 2);
  assert.deepEqual(loadOnboardingDraft(storage, 'one', server), {});
});

test('rules survive a quit with supported values; no storage never interrupts onboarding', () => {
  const storage = memory();
  const server = onboardingState({ displayName: 'Trader', markets: ['stocks'], risk: 0.5, step: 3 }, true);
  const input = { values: { risk: 1.5, loss: 4, trades: 'invalid' }, hardRules: ['trades', 'fake', 'trades'] };
  saveOnboardingDraft(storage, 'one', 3, input, server);
  assert.deepEqual(loadOnboardingDraft(storage, 'one', server), { values: { risk: 1.5, loss: 4, trades: 3 }, hardRules: ['trades'] });
  assert.doesNotThrow(() => saveOnboardingDraft(undefined, 'one', 3, input, server));
  assert.deepEqual(loadOnboardingDraft(undefined, 'one', server), {});
});
