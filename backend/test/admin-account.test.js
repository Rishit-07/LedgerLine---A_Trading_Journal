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
    body: { twoStepRequired: process.env.REQUIRE_REVIEWER_MFA === 'true' },
  });
});

test('admin account view does not bypass required two-step sign-in', async () => {
  const prior = process.env.REQUIRE_REVIEWER_MFA;
  process.env.REQUIRE_REVIEWER_MFA = 'true';
  try {
    assert.equal((await account({ email_verified: true, email, mfa: false })).status, 403);
  } finally {
    if (prior === undefined) delete process.env.REQUIRE_REVIEWER_MFA;
    else process.env.REQUIRE_REVIEWER_MFA = prior;
  }
});
