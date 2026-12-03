import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptsSignup, createNewAccount, hasAccount, SIGNUP_VERSION } from '../src/signup.js';
import { signupAcceptance } from '../../frontend/src/pages/signup-disclosure.js';

test('signup accepts the current notice only with both explicit confirmations', () => {
  assert.equal(signupAcceptance.version, SIGNUP_VERSION);
  assert.equal(acceptsSignup(signupAcceptance), true);
  for (const data of [null, {}, { terms: '2026-11' }, { ...signupAcceptance, adult: false },
    { ...signupAcceptance, adult: 'true' }, { ...signupAcceptance, acceptTerms: undefined },
    { ...signupAcceptance, version: 'stale' }]) {
    assert.equal(acceptsSignup(data), false);
  }
});

test('the account record and acceptance are inserted in the same database statement', async () => {
  const db = { async query(sql, params) {
    assert.match(sql, /INSERT INTO ledgerline_accounts/);
    assert.match(sql, /ON CONFLICT \(firebase_uid\) DO NOTHING/);
    assert.match(sql, /INSERT INTO terms_acceptances/);
    assert.match(sql, /FROM account a CROSS JOIN \(VALUES \('terms'\), \('privacy'\)\)/);
    assert.match(sql, /SELECT created_at FROM account/);
    assert.deepEqual(params, ['auth-uid', null, SIGNUP_VERSION]);
    return { rowCount: 1 };
  } };
  assert.equal((await createNewAccount(db, 'auth-uid', null)).rowCount, 1);
  assert.equal(await hasAccount({ query: async (_, params) => ({ rowCount: +(params[0] === 'auth-uid') }) }, 'auth-uid'), true);
  assert.equal(await hasAccount({ query: async () => ({ rowCount: 0 }) }, 'other'), false);
});
