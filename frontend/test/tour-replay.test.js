import assert from 'node:assert/strict';
import test from 'node:test';
import { setTourReplay, tourReplayDestination, tourReplayEnabled, tourRequestFor } from '../src/tour-replay.js';

const dashboard = '/api/dashboard-tour';
const workspace = '/api/workspace-tour';

test('preview is scoped to the enabled account, persists through refresh and resets on login', async () => {
  const state = new Map();
  globalThis.localStorage = {
    getItem: k => state.get(k) ?? null,
    setItem: (k,v) => state.set(k,v),
    removeItem: k => state.delete(k),
  };
  globalThis.location = { hash:'', pathname:'/dashboard', search:'?view=example&tour-replay=on' };
  globalThis.history = { state:{}, replaceState: (_state,_title,url) => {
    assert.equal(url,'/dashboard?view=example');
    location.search='?view=example';
  }};
  let authTime='initial login';
  const user = { uid:'sample-a', getIdTokenResult:async () => ({authTime}) };
  const other = { ...user, uid:'sample-b' };
  const calls = [];
  const request = async (...args) => { calls.push(args); return { show:false, production:true }; };
  const replay = { show:true, replay:true };
  let wrapped = tourRequestFor(user, request);

  assert.deepEqual(await wrapped(dashboard,'POST',{}), replay);
  assert.deepEqual(await wrapped(workspace,'POST',{page:'/journal'}), replay);
  assert.deepEqual(await wrapped(workspace,'POST',{page:'/clubs'}), replay);
  assert.deepEqual(await wrapped(workspace,'POST',{page:'/clubs'}), { show:false });
  wrapped = tourRequestFor(user,request);
  assert.deepEqual(await wrapped(dashboard,'POST',{}), { show:false });
  assert.equal(calls.length,0);
  assert.equal(tourReplayEnabled(user.uid),true);
  assert.equal(tourReplayEnabled(other.uid),false);
  location.search='?view=example&tour-replay=on';
  wrapped = tourRequestFor(user,request);
  assert.deepEqual(await wrapped(dashboard,'POST',{}), replay);
  assert.deepEqual(await wrapped(dashboard,'POST',{}), { show:false });
  assert.deepEqual(await wrapped(workspace,'POST',{page:'/journal'}), { show:false });
  setTourReplay(other.uid,true);
  assert.equal(tourReplayEnabled(other.uid),true);
  setTourReplay(other.uid,false);

  assert.equal((await tourRequestFor(other,request)(dashboard,'POST',{})).production,true);
  await wrapped('/api/trades','POST',{note:'unchanged'});
  assert.deepEqual(calls.at(-1),['/api/trades','POST',{note:'unchanged'}]);

  authTime='fresh login';
  wrapped = tourRequestFor(user, request);
  assert.deepEqual(await wrapped(dashboard,'POST',{}), replay);
  assert.deepEqual(await wrapped(workspace,'POST',{page:'/journal'}), replay);
  assert.equal(calls.length,2);

  location.search='?view=example&tour-replay=off';
  assert.equal((await tourRequestFor(user,request)(dashboard,'POST',{})).production,true);
});

test('sign-in redirects preserve only validated preview destinations', () => {
  assert.equal(tourReplayDestination('/dashboard','?tour-replay=on&next=https://example.com'),'/dashboard?tour-replay=on');
  assert.equal(tourReplayDestination('/admin','?tour-replay=off'),'/admin?tour-replay=off');
  assert.equal(tourReplayDestination('/clubs','?tour-replay=on'),null);
  assert.equal(tourReplayDestination('https://example.com','?tour-replay=on'),null);
  assert.equal(tourReplayDestination('/dashboard','?tour-replay=true'),null);
});
