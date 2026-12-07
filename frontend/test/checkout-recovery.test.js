import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutPointer, recoverCheckout, checkoutSheetHistory, checkoutPolling} from '../src/features/billing/recovery.js';

test('invalid or disabled tab storage does not block server-side checkout recovery', () => {
  let data = '{incomplete';
  const store = checkoutPointer(() => ({
    getItem: () => data, setItem: (_,value) => { data=value; }, removeItem: () => { data=null; },
  }),'checkout');
  const pending = {id:'a4c9-93f2',plan:'mentor',months:3};
  assert.deepEqual(recoverCheckout(store.read(),pending,'/subscriptions'),{...pending,destination:'/subscriptions'});
  store.save({...pending,destination:'/reports',paymentUrl:'https://example.invalid'});
  assert.deepEqual(store.read(),{id:pending.id,destination:'/reports'});
  assert.equal(recoverCheckout(store.read(),pending,'/subscriptions').destination,'/reports');
  store.clear();assert.equal(store.read(),null);
  const blocked = checkoutPointer(() => { throw Error('Storage is off'); },'checkout');
  blocked.save(pending);blocked.clear();
  assert.deepEqual(recoverCheckout(blocked.read(),pending,'/spaces'),{...pending,destination:'/spaces'});
  assert.equal(recoverCheckout({id:'<bad'},{id:null},'/spaces'),null);
});

test('the first Back leaves only the payment sheet and preserves route history', () => {
  const entries = [{ledgerlineWorkspaceEntry:'route-1'}];
  let at=0, backs=0;
  const history = {
    get state(){return entries[at];},
    pushState(state){entries[++at]=state;},
    replaceState(state){entries[at]=state;},
    back(){backs++;}
  };
  const sheet=checkoutSheetHistory(history,()=>'/subscriptions','uid');
  sheet.open();sheet.open();assert.equal(at,1);assert.equal(sheet.isOpen(),true);
  assert.equal(history.state.ledgerlineWorkspaceEntry,'route-1');
  sheet.close();sheet.close();assert.equal(backs,1);
  at--;assert.equal(sheet.sync(),false);
  at++;assert.equal(sheet.sync(),true,'forward restores the same sheet');
  sheet.clear();assert.equal(sheet.isOpen(),false);
  assert.deepEqual(history.state,{ledgerlineWorkspaceEntry:'route-1'});
});

test('checkout status resumes after cached-page restore without overlapping requests', async () => {
  let calls=0, finish, eligible=true, pending;
  const poll=checkoutPolling(() => { calls++;return new Promise(ok => {finish=ok;}); }, {
    eligible:()=>eligible,set:fn=>{pending=fn;return fn;},clear:()=>{pending=undefined;}
  });
  const first=poll.resume();poll.pause();
  await poll.resume();assert.equal(calls,1);
  finish();await first;assert.equal(typeof pending,'function');
  poll.pause();assert.equal(pending,undefined);
  const restored=poll.resume();assert.equal(calls,2);
  eligible=false;finish();await restored;assert.equal(pending,undefined);
});
