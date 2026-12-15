import test from 'node:test';
import assert from 'node:assert/strict';
import { authEmail, hasExistingAccount, isAppleRelay, passwordProblem, signupPasswordStrength } from '../src/auth-input.js';

test('blank or invalid email cannot start Firebase auth; aliases remain unchanged', () => {
  assert.equal(authEmail('   '), null);
  assert.equal(authEmail('no-at', false), null);
  assert.equal(authEmail(' Person+alias@example.com '), 'Person+alias@example.com');
  assert.equal(authEmail('ab12@privaterelay.appleid.com'), 'ab12@privaterelay.appleid.com');
});

test('signup checks length and obvious weak choices without changing existing credentials', () => {
  assert.match(passwordProblem(' \u2002  \t   ', true), /other than spaces/);
  assert.match(passwordProblem('Gr8!qx', true), /at least 7/);
  assert.match(passwordProblem('', false), /Enter your password/);
  assert.equal(passwordProblem('Gr8!qxW', true), null);
  assert.match(passwordProblem('1234567', true), /common or repeated/);
  assert.equal(passwordProblem('  cabin kettle ivy  ', true), null);
  assert.match(passwordProblem('Password20267890!', true), /common or repeated/);
  assert.match(passwordProblem('Ab!7Ab!7Ab!7Ab!7', true), /common or repeated/);
  assert.match(passwordProblem('🔒🚀🌈☕🎉🪴', true), /at least 7/);
  assert.equal(passwordProblem('🔒🚀🌈☕🎉🪴📙', true), null);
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

test('the live meter flags invalid passwords and rewards length without requiring symbols', () => {
  assert.equal(signupPasswordStrength('').level, 0);
  assert.equal(signupPasswordStrength('Pass1!').label, 'Weak');
  assert.equal(signupPasswordStrength('Gr8!qxW').label, 'Fair');
  assert.equal(signupPasswordStrength('lilac fern kiwi').label, 'Good');
  assert.equal(signupPasswordStrength('turquoise cabin kettle ivy').label, 'Strong');
});
