import test from 'node:test';
import assert from 'node:assert/strict';
import { billingReturnDestination, billingSuccessPath, subscriptionNext } from '../src/features/billing/route.js';

test('Mentorship plan links keep their origin through sign-in and checkout', () => {
  for (const plan of ['mentor','pro']) {
    const url = '/subscriptions?plan='+plan+'&from=mentorship';
    assert.equal(subscriptionNext(url),url);
  }
  assert.equal(billingReturnDestination('mentorship'),'/mentorship');
  assert.equal(billingSuccessPath('/mentorship'),'/mentorship');
});

test('checkout still returns Reports and Spaces users to their own pages', () => {
  assert.equal(billingSuccessPath(billingReturnDestination('reports')),'/reports?welcome=pro');
  assert.equal(billingSuccessPath(billingReturnDestination('spaces')),'/spaces');
  for (const source of ['__proto__','//bad.example','https://bad.example',null])
    assert.equal(billingReturnDestination(source),'/subscriptions');
  assert.equal(billingSuccessPath('//bad.example'),'/subscriptions');
});
