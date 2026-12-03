import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceMorphPath } from '../src/pages/workspace-soft-path.js';

test('soft workspace navigation only accepts supported first-party routes without deep-link state', () => {
  const origin='https://ledgerline.example';
  const paths=['/dashboard','/profile','/journal','/plan','/history','/calendar','/mistake','/sizing','/forecast'];
  for (const path of paths) assert.equal(workspaceMorphPath(new URL(path,origin),origin),path);
  for (const path of ['/auth','/settings','/subscriptions','/admin','/clubs/sample','/history?tradeId=1','/dashboard?tour-replay=on','/dashboard#log-trade','/plan#notes','https://outside.example/plan']) {
    assert.equal(workspaceMorphPath(new URL(path,origin),origin),null);
  }
});
