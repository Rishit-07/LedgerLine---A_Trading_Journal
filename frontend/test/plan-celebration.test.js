import assert from 'node:assert/strict';
import test from 'node:test';
import { showPlanCelebration, planCelebrationSessionKey } from '../src/features/billing/celebration-flow.js';

const expiry='2027-01-19T12:30:00Z';
const payment={invoice_id:'147',plan:'pro',refunded:false};
function harness(stopAt) {
 const calls=[];
 const push=(type)=>(...args)=>{calls.push([type,...args]);return type===stopAt?false:undefined;};
 return {calls,ops:{paymentConfirmed:push('payment'),planReady:push('plan'),receipt:push('receipt'),accessNote:push('note')}};
}

test('reviewed verified payment plays payment, then plan, then its real receipt',async()=>{
 const {ops,calls}=harness();
 assert.equal(await showPlanCelebration({kind:'paid',plan:'pro',payment,activeUntil:expiry},ops),true);
 assert.deepEqual(calls.map(([kind])=>kind),['payment','plan','receipt']);
 assert.equal(calls[1][3],expiry);
 assert.equal(calls[2][1],payment);
});

test('complimentary Mentor access and staff credits never play payment or open an invoice',async()=>{
 for(const kind of ['grant','credited']){
  const {ops,calls}=harness();
  await showPlanCelebration({kind,plan:'mentor',activeUntil:expiry,payment},ops);
  assert.deepEqual(calls.map(([step])=>step),['plan','note']);
  assert.equal(calls[0][1],'mentor');
  assert.equal(calls[1][1].kind,kind);
 }
});

test('missing, refunded and mismatched receipts fall back to neutral access confirmation',async()=>{
 for(const bad of [undefined,{...payment,refunded:true},{...payment,plan:'mentor'}]){
  const {ops,calls}=harness();
  await showPlanCelebration({kind:'paid',plan:'pro',payment:bad},ops);
  assert.deepEqual(calls.map(([step])=>step),['plan','note']);
  assert.equal(calls[1][1].kind,'credited');
 }
});

test('dismissal stops the remaining steps; unknown plans never play',async()=>{
 const {ops,calls}=harness('payment');
 await showPlanCelebration({kind:'paid',plan:'pro',payment},ops);
 assert.equal(await showPlanCelebration({kind:'grant',plan:'free'},ops),false);
 assert.deepEqual(calls,[['payment','Pro']]);
 assert.notEqual(planCelebrationSessionKey('one'),planCelebrationSessionKey('two'));
});
