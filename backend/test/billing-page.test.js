import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import pg from 'pg';

import {legacyBillingRoute,subscriptionRedirect,subscriptionNext} from '../../frontend/src/features/billing/route.js';
test('legacy billing paths and tab links redirect once',()=>{
 assert.equal(legacyBillingRoute('/settings/billing',''),true);
 assert.equal(legacyBillingRoute('/settings','?tab=billing'),true);
 assert.equal(legacyBillingRoute('/billing',''),true);
 assert.equal(legacyBillingRoute('/subscriptions',''),false);
 assert.equal(legacyBillingRoute('/settings','?tab=privacy'),false);
});

test('subscription redirects and sign-in preserve the plan, origin, unlock, and tab',()=>{
 assert.equal(subscriptionRedirect('/billing','?plan=mentor&from=spaces','#usage'),'/subscriptions?plan=mentor&from=spaces#usage');
 assert.equal(subscriptionRedirect('/settings','?tab=billing&unlock=pro','#receipts'),'/subscriptions?unlock=pro#receipts');
 assert.equal(subscriptionRedirect('/subscriptions','?from=reports','#usage'),null);
 assert.equal(subscriptionRedirect('/clubs','?tab=billing',''),null);
 assert.equal(subscriptionNext('/billing?from=reports#usage'),'/subscriptions?from=reports#usage');
 for(const path of ['//example.test/billing','https://example.test/billing','/billing/other','/subscriptions-extra','/settings?next=/subscriptions']) assert.equal(subscriptionNext(path),null);
});
