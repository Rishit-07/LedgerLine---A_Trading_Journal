import test from 'node:test';
import assert from 'node:assert/strict';
import { billingReturnDestination, billingSuccessPath, subscriptionNext, subscriptionRedirect, subscriptionTerm, subscriptionWithTerm } from '../src/features/billing/route.js';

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

test('landing pricing keeps the quoted period through the legacy route and sign-in', () => {
  for (const plan of ['pro', 'mentor']) {
    const old = '/billing?plan='+plan+'&from=mentorship#plans';
    const path = '/subscriptions?plan='+plan+'&from=mentorship';
    const yearly = subscriptionWithTerm(old,'yearly');
    assert.equal(yearly,path+'&term=yearly#plans');
    assert.equal(subscriptionRedirect('/billing','?plan='+plan+'&term=yearly','#plans'),
      '/subscriptions?plan='+plan+'&term=yearly#plans');
    assert.equal(subscriptionNext(yearly),yearly);
    assert.equal(subscriptionTerm(new URL(yearly,'https://ledgerline.invalid').search), 'yearly');
    assert.equal(subscriptionWithTerm(yearly,'monthly'),path+'#plans');
  }
  assert.equal(subscriptionTerm('?term=weekly'),'monthly');
  assert.equal(subscriptionWithTerm('/auth','yearly'),null);
  assert.equal(subscriptionWithTerm('https://example.com/subscriptions','yearly'),null);
});
