import assert from 'node:assert/strict';
import test from 'node:test';
import { money, subscriptionOffer } from '../src/features/billing/offer.js';
import { PRICES, priceFor, PERIODS } from '../../backend/src/billing-config.js';

const data = { plans:Object.fromEntries(Object.entries(PRICES).map(([key, plan])=>[
  key, Object.fromEntries(Object.entries(plan).map(([field, cents])=>[field,cents/100])),
])) };

test('1, 3 and 12 month totals agree with the server, including second payment pricing',()=>{
  for (const plan of Object.keys(PRICES)) for (const months of PERIODS) for (const paid of [0,1,2]) {
    const quote=subscriptionOffer({...data,paidCount:{[plan]:paid}},plan,months);
    assert.equal(quote.total,priceFor(plan,months,paid).cents);
    assert.equal(quote.full,priceFor(plan,months,0).cents);
    assert.equal(quote.monthlyEquivalent,months===1?null:Math.round(quote.total/months));
  }
});

test('yearly savings are derived from the standard plan prices, independently of personalized offers',()=>{
  for (const plan of Object.keys(PRICES)) {
    const quote=subscriptionOffer({...data,paidCount:{[plan]:1}},plan,12);
    assert.equal(quote.annualSaving,12*PRICES[plan].monthly-PRICES[plan].yearly);
  }
  assert.equal(money(5900),'$59.00');
});

test('the second-payment offer takes precedence over a streak reward and never stacks',()=>{
  const second=subscriptionOffer({...data,paidCount:{pro:1},discount:{percent:30}},'pro',3);
  assert.equal(second.source,'second');
  assert.equal(second.total,priceFor('pro',3,1).cents);
  const reward=subscriptionOffer({...data,paidCount:{pro:2},discount:{percent:30}},'pro',3);
  assert.equal(reward.source,'reward');
  assert.equal(reward.total,second.total);
});
