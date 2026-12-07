import test from 'node:test';
import assert from 'node:assert/strict';
import { authEmail, hasExistingAccount, isAppleRelay, passwordProblem } from '../src/auth-input.js';

test('blank or invalid email cannot start Firebase auth; aliases remain unchanged', () => {
  assert.equal(authEmail('   '), null);
  assert.equal(authEmail('no-at', false), null);
  assert.equal(authEmail(' Person+alias@example.com '), 'Person+alias@example.com');
  assert.equal(authEmail('ab12@privaterelay.appleid.com'), 'ab12@privaterelay.appleid.com');
});

test('signup refuses only-whitespace passwords without changing actual secrets', () => {
  assert.match(passwordProblem(' \u2002  \t   ', true), /other than spaces/);
  assert.match(passwordProblem('short', true), /at least 10/);
  assert.match(passwordProblem('', false), /Enter your password/);
  assert.equal(passwordProblem('  abc def  ', true), null);
  assert.equal(passwordProblem(' xyz ', false), null);
});

test('duplicate recovery is limited to Firebase account conflicts', () => {
  assert.equal(hasExistingAccount('auth/email-already-in-use'), true);
  assert.equal(hasExistingAccount('auth/account-exists-with-different-credential'), true);
  assert.equal(hasExistingAccount('auth/invalid-credential'), false);
});

test('relay delivery hints apply only to actual Apple private relay addresses', () => {
  assert.equal(isAppleRelay('ab12@PrivateRelay.AppleID.com'), true);
  assert.equal(isAppleRelay('ab12@privaterelay.appleid.com.example.net'), false);
  assert.equal(isAppleRelay('someone@example.com'), false);
  assert.equal(isAppleRelay(null), false);
});
