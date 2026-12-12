import assert from 'node:assert/strict';
import test from 'node:test';
import { controlCue, SOUND_PREFERENCE, soundsEnabled, setSoundsEnabled, tradeSound } from '../src/ui-sounds.js';

test('sound opt-in is explicit and independent of haptics', () => {
  const values = new Map([['ledgerline.haptics.v1', 'on']]);
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  assert.equal(soundsEnabled(storage), false);
  setSoundsEnabled(true, storage);
  assert.equal(values.get(SOUND_PREFERENCE), 'on');
  assert.equal(soundsEnabled(storage), true);
  setSoundsEnabled(false, storage);
  assert.equal(soundsEnabled(storage), false);
  assert.equal(values.get('ledgerline.haptics.v1'), 'on');
  assert.equal(soundsEnabled({ getItem() { throw Error('blocked'); } }), false);
});

const trade = (data, body = {}, method = 'POST', path = '/api/trades') => tradeSound(path, method, body, data);
test('a saved trade plays one cue; history, rejected writes and each row of a CSV stay silent', () => {
  assert.equal(trade({ saved: true }), 'success');
  assert.equal(trade({ saved: true, streak: { milestoneHaptic: { key: 'new-streak' } } }), 'milestone');
  assert.equal(trade({ saved: false }), undefined);
  assert.equal(trade({ saved: true }, { importReceipt: true }), undefined);
  assert.equal(trade({ saved: true }, {}, 'GET'), undefined);
});

test('only trusted actions on enabled controls generate cues', () => {
  const tapped = (state, { blocked = false, trusted = true } = {}) => {
    const control = { getAttribute: name => name === 'aria-checked' ? state : null, matches: () => false, closest: () => blocked ? control : null };
    return controlCue({ type: 'click', isTrusted: trusted, target: { closest: selector => selector.startsWith('button,') ? control : null } });
  };
  assert.equal(tapped(null), 'click');
  assert.equal(tapped('false'), 'toggleOn');
  assert.equal(tapped('true'), 'toggleOff');
  assert.equal(tapped(null, { blocked: true }), null);
  assert.equal(tapped(null, { trusted: false }), null);
  assert.equal(controlCue({ type: 'change', isTrusted: true, target: { checked: true, matches: x => x === 'input[type="checkbox"]' } }), 'toggleOn');
});
