import test from 'node:test';
import assert from 'node:assert/strict';
import { workspaceMorphPath } from '../src/pages/workspace-soft-path.js';

test('soft workspace navigation only accepts supported first-party routes without deep-link state', () => {
  const origin='https://ledgerline.example';
  const paths=['/plan','/history','/calendar','/mistake','/sizing','/forecast'];
  for (const path of paths) assert.equal(workspaceMorphPath(new URL(path,origin),origin),path);
  for (const path of ['/auth','/dashboard','/subscriptions','/admin','/clubs/sample','/history?tradeId=1','/plan#notes','https://outside.example/plan']) {
    assert.equal(workspaceMorphPath(new URL(path,origin),origin),null);
  }
});
