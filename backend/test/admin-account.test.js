import test from 'node:test';
import assert from 'node:assert/strict';
const email = 'reviewer@example.test';
process.env.REVIEWER_EMAIL = email;
const { createAdminHubApi } = await import('../src/admin-hub.js');

async function account(claims) {
  const pool = { query() { assert.fail('The account view must not query operational or customer data.'); } };
  let output;
  const response = {
    writeHead(status) { this.status = status; },
    end(body) { output = { status: this.status, body: JSON.parse(body) }; },
  };
  const api = createAdminHubApi(pool, {
    authenticate: async (_request, res) => {
      if (!claims) { res.writeHead(401); res.end(JSON.stringify({ error: 'Sign in.' })); }
      return claims;
    },
  });
  await api.handler({ url: '/api/admin?view=account', method: 'GET' }, response);
  return output;
}

test('admin account view requires the same verified reviewer gate', async () => {
  assert.equal((await account(null)).status, 401);
  assert.equal((await account({ email_verified: true, email: 'member@example.test', admin: true, mfa: true })).status, 403);
  assert.equal((await account({ email_verified: false, email, mfa: true })).status, 403);
  assert.deepEqual(await account({ email_verified: true, email, mfa: true }), {
    status: 200,
    body: { twoStepRequired: true },
  });
});

test('configured reviewer receives enrollment guidance until two-step sign-in is verified', async () => {
  const result = await account({ email_verified: true, email, admin: true, mfa: false });
  assert.equal(result.status, 403);
  assert.equal(result.body.reason, 'admin_two_step_required');
});

test('no configured reviewer means no admin access; optional UID pins the configured account', async () => {
  const claims = { uid: 'reviewer-1', email, email_verified: true, mfa: true };
  const previousUid = process.env.REVIEWER_UID;
  try {
    delete process.env.REVIEWER_EMAIL;
    assert.equal((await account(claims)).status, 403);
    process.env.REVIEWER_EMAIL = email;
    process.env.REVIEWER_UID = 'reviewer-1';
    assert.equal((await account(claims)).status, 200);
    assert.equal((await account({ ...claims, uid: 'other' })).status, 403);
  } finally {
    process.env.REVIEWER_EMAIL = email;
    if (previousUid === undefined) delete process.env.REVIEWER_UID;
    else process.env.REVIEWER_UID = previousUid;
  }
});
