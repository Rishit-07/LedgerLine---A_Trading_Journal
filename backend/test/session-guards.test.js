import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Exercise the HTTP auth decision with only synthetic claims and service doubles.
const source = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
const definition = source.slice(source.indexOf('async function authenticateRequest('), source.indexOf('async function loadAccount('));
function setup({ verify, mfaEnrolledAt = null, deviceStatus = null } = {}) {
  const verification = [], responses = [];
  const authenticate = runInNewContext(definition + '\nauthenticateRequest;', {
    URL, hasAdminCreds: true, process: { env: { FIELD_ENCRYPTION_KEY: 'configured-fixture' } },
    auth: { async verifyIdToken(token, checkRevocation) {
      verification.push(checkRevocation);
      if (verify) return verify(checkRevocation);
      return { email_verified: true, email: 'fixture@example.test', uid: 'fixture-user' };
    } },
    send: (_response, status) => responses.push(status),
    moderationAccount: async () => ({mfaEnrolledAt}),
    moderationDenial: () => null, activeModerationView: () => null,
    isReviewerEmail: () => false, passkeySession: () => false, checkSession: () => false,
    devices: { check: async () => deviceStatus },
    chat: null, pool: {},
  });
  const request = (url, method = 'GET') => ({url, method, headers:{authorization:'Bearer synthetic-test'}});
  return { authenticate, request, verification, responses };
}

test('receipt, chat downloads, settlement status and MFA status verify Firebase revocation', async () => {
  const f = setup();
  for (const path of ['/api/billing/invoice', '/api/billing/status', '/api/mfa/status', '/api/chat?id=fixture&export=zip', '/api/chat?file=5']) {
    assert.ok(await f.authenticate(f.request(path), {}));
  }
  assert.ok(await f.authenticate(f.request('/api/workspace'), {}));
  assert.deepEqual(f.verification, [true, true, true, true, true, false]);
});

test('optional support identity does not attach unverified sign-ins or bypass session checks', async () => {
  const allowed = setup();
  assert.equal((await allowed.authenticate(allowed.request('/api/support', 'POST'), null, {optional:true})).uid, 'fixture-user');
  assert.deepEqual(allowed.verification, [true]);
  const cases = [
    setup({verify: () => { throw Error('Firebase session revoked'); }}),
    setup({mfaEnrolledAt: '2026-12-01'}),
    setup({deviceStatus:{status:401,body:{sessionRevoked:true}}}),
  ];
  for (const app of cases) {
    assert.equal(await app.authenticate(app.request('/api/support','POST'),null,{optional:true}), undefined);
    assert.deepEqual(app.verification, [true]);
    assert.deepEqual(app.responses, []);
  }
});
