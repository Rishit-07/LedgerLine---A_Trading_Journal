import assert from 'node:assert/strict';
import test from 'node:test';
import { nextBattleMoment, rememberBattleResult } from '../src/features/streak/battle-moments.js';

const completed = (id) => ({ id, status: 'completed' });
const storage = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

const installStorage = (t, name, value) => {
  const prev = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => prev ? Object.defineProperty(globalThis, name, prev) : delete globalThis[name]);
};

test('Friends shows one newly completed battle, not the historical backlog', (t) => {
  installStorage(t, 'localStorage', storage());
  const active = { id: '103', status: 'active' };
  const initial = [active, completed('102'), completed('101')];
  assert.equal(nextBattleMoment('friend-a', initial), initial[1]);
  assert.equal(nextBattleMoment('friend-a', structuredClone(initial)), undefined);
  const justFinished = completed(active.id);
  assert.equal(nextBattleMoment('friend-a', [justFinished, ...initial.slice(1)]), justFinished);
  assert.equal(nextBattleMoment('friend-a', [justFinished, ...initial.slice(1)]), undefined);
  assert.equal(nextBattleMoment('friend-b', initial), initial[1]);
});

test('an older battle that completes later can still show a new result', () => {
  const later = completed('201');
  const first = completed('202');
  assert.equal(nextBattleMoment('friend-c', [first, { ...later, status: 'active' }]), first);
  assert.equal(nextBattleMoment('friend-c', [first, later]), later);
});

test('a manually opened result does not auto-open again with blocked storage', (t) => {
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  installStorage(t, 'localStorage', blocked);
  installStorage(t, 'sessionStorage', blocked);
  const battle = completed('301');
  rememberBattleResult('friend-d', battle.id);
  assert.equal(nextBattleMoment('friend-d', [battle]), undefined);
  const next = completed('302');
  assert.equal(nextBattleMoment('friend-d', [next, battle]), next);
  assert.equal(nextBattleMoment('friend-d', [next, battle]), undefined);
});

test('a previously acknowledged result does not trigger earlier historical results after upgrade', (t) => {
  const oldStorage = storage();
  oldStorage.setItem('fr:battle:402', '1');
  installStorage(t, 'localStorage', oldStorage);
  assert.equal(nextBattleMoment('friend-e', [completed('402'), completed('401')]), undefined);
  const newBattle = completed('403');
  assert.equal(nextBattleMoment('friend-e', [newBattle, completed('402'), completed('401')]), newBattle);
});

test('a browser reload reuses a stored acknowledgment', async (t) => {
  installStorage(t, 'localStorage', storage());
  const battle = completed('501');
  assert.equal(nextBattleMoment('friend-f', [battle]), battle);
  const reloaded = await import('../src/features/streak/battle-moments.js?reloaded');
  assert.equal(reloaded.nextBattleMoment('friend-f', [battle]), undefined);
});
