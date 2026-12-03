import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceMorphPath } from '../src/pages/workspace-soft-path.js';

test('soft navigation includes the account pages and approved local tabs only', () => {
  const origin='https://ledgerline.example';
  const paths=['/dashboard','/profile','/journal','/plan','/history','/calendar','/mistake','/sizing','/forecast',
    '/notifications','/streak','/settings','/badges','/rewards','/tickets','/subscriptions','/clubs',
    '/streak?tab=friends','/settings#security','/notifications#newsletter','/subscriptions#invoices'];
  for (const path of paths) assert.equal(workspaceMorphPath(new URL(path,origin),origin),new URL(path,origin).pathname);
  for (const path of ['/auth','/support','/admin','/clubs/sample','/clubs?post=sample','/streak?invite=sample','/history?tradeId=1',
    '/subscriptions?from=reports','/dashboard?tour-replay=on','/dashboard#log-trade','/plan#notes','https://outside.example/plan']) {
    assert.equal(workspaceMorphPath(new URL(path,origin),origin),null);
  }
});
