import test from 'node:test';
import assert from 'node:assert/strict';
import { HAPTIC_PATTERNS, HAPTIC_PREFERENCE, hapticsEnabled, setHapticsEnabled, playHaptic, responseHaptics, queueMilestone } from '../src/haptics.js';

const store = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k,v) };
};

test('haptics are on by default, preserve explicit choices, and all patterns respect off', () => {
  const storage = store(), pulses = [];
  const device = { vibrate(value) { pulses.push(value); return true; } };
  const opt = { storage, device };
  assert.equal(hapticsEnabled(storage), true);
  assert.equal(storage.getItem(HAPTIC_PREFERENCE), null);
  for (const kind of Object.keys(HAPTIC_PATTERNS)) assert.equal(playHaptic(kind,opt),true);
  assert.deepEqual(pulses,Object.values(HAPTIC_PATTERNS));
  setHapticsEnabled(false,storage);
  assert.equal(storage.getItem(HAPTIC_PREFERENCE), 'off');
  assert.equal(hapticsEnabled({ getItem: storage.getItem }), false); // new reader, same saved choice
  for (const kind of Object.keys(HAPTIC_PATTERNS)) assert.equal(playHaptic(kind,opt),false);
  assert.deepEqual(pulses,Object.values(HAPTIC_PATTERNS));
  setHapticsEnabled(true,storage);
  assert.equal(hapticsEnabled(storage),true);
});

test('unreadable storage does not override a potentially saved opt-out', () => {
  const storage = { getItem() { throw new Error('storage blocked'); } };
  assert.equal(hapticsEnabled(storage), false);
  assert.equal(playHaptic('reward', { storage, device: { vibrate: assert.fail } }), false);
});

test('hidden, unactivated and unsupported browsers do not buzz', () => {
  const storage = store();
  setHapticsEnabled(true,storage);
  assert.equal(playHaptic('badge',{storage,device:{vibrate:assert.fail},visible:false}),false);
  assert.equal(playHaptic('badge',{storage,device:{userActivation:{hasBeenActive:false},vibrate:assert.fail}}),false);
  assert.equal(playHaptic('reward',{storage,device:{}}),false);
});

test('only newly confirmed rewards and celebration responses, strongest wins, no duplicate replay', async (t) => {
  t.mock.timers.enable({ apis:['setTimeout'] });
  const old = Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const priorStorage = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const storage = store(), calls = [];
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{vibrate(v){calls.push(v);return true;}}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});
  t.after(() => {
    if(old)Object.defineProperty(globalThis,'navigator',old);else delete globalThis.navigator;
    if(priorStorage)Object.defineProperty(globalThis,'localStorage',priorStorage);else delete globalThis.localStorage;
  });
  setHapticsEnabled(true, storage);
  responseHaptics('a','/api/streak','GET',null,{milestoneHaptic:{kind:'streak',key:'day-1'}});
  responseHaptics('a','/api/rewards','GET',null,{vouchers:[{id:'old'}]});
  responseHaptics('a','/api/rewards','POST',{action:'claim',id:'old'},{claimed:false});
  t.mock.timers.tick(250);
  assert.deepEqual(calls,[]);
  responseHaptics('a','/api/streak/rest-day','POST',{}, {milestoneHaptic:{kind:'streak',key:'day-1'}});
  queueMilestone('a','badge','badge-1');
  responseHaptics('a','/api/rewards','GET',null,{newlyUnlocked:['a1']});
  t.mock.timers.tick(250);
  assert.deepEqual(calls,[HAPTIC_PATTERNS.reward]);
  queueMilestone('a','reward','unlock:a1');
  t.mock.timers.tick(250);
  assert.equal(calls.length,1);
});

test('action, challenge, milestone and event patterns all have distinct rhythms', () => {
  const patterns = Object.values(HAPTIC_PATTERNS).map(v=>JSON.stringify(v));
  assert.equal(new Set(patterns).size,patterns.length);
});
