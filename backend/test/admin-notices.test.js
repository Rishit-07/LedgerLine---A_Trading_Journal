const reviewerEmail = 'reviewer@example.test';
process.env.REVIEWER_EMAIL = reviewerEmail;
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createAdminUsersApi } from '../src/admin-users.js';

/** Runs one admin action against a fake database and returns the notifications that were written. */
async function run(body) {
  const notices = [];
  const answer = (sql, params = []) => {
    if (/INSERT INTO notifications/.test(sql)) { notices.push({ kind: params[1], title: params[3], body: params[4], target: params[5] }); return { rows: [{ id: '1', kind: params[1], title: params[3], body: params[4], target_url: params[5], actor_id: null }], rowCount: 1 }; }
    if (/SELECT\s*CASE WHEN data->>'moderation_kind'/.test(sql)) return {rows:[{available:true,kind:'suspend'}],rowCount:1};
    return { rows: [{ ok: 1 }], rowCount: 1 };
  };
  const client = { query: async (sql, params) => answer(sql, params), release() {} };
  const pool = { query: async (sql, params) => answer(sql, params), connect: async () => client };
  const auth = { updateUser: async () => {}, revokeRefreshTokens: async () => {} };
  const api = createAdminUsersApi(pool, { authenticate: async () => ({ uid: 'admin1', admin: true, mfa: true, email_verified: true, email: (reviewerEmail) }), auth });
  const request = Readable.from([Buffer.from(JSON.stringify(body))]);
  Object.assign(request, { method: 'POST', url: '/api/admin/users', headers: { 'content-type': 'application/json' } });
  let status = 0;
  const response = { writeHead(code) { status = code; }, end() {} };
  await api.handler(request, response);
  return { status, notices };
}

const base = { uid: 'user1', reason: 'Checked by an admin' };

test('granting Pro sends an informational billing notice', async () => {
  const { status, notices } = await run({ ...base, action: 'grant', plan: 'pro', days: 30 });
  assert.equal(status, 200);
  assert.equal(notices.length, 1);
  assert.equal(notices[0].kind, 'billing');
  assert.equal(notices[0].target, '/billing');
  assert.match(notices[0].title, /Pro plan was added/);
});
test('suspending and restoring an account each send a security notice', async () => {
  const off = await run({ ...base, action: 'suspend',days:7 });
  const on = await run({ ...base, action: 'restore_access' });
  assert.equal(off.notices[0].kind, 'security');
  assert.match(off.notices[0].title, /suspended/);
  assert.match(on.notices[0].title, /restored/);
});
test('ending a plan, signing out everywhere and vouchers are all announced', async () => {
  for (const [action, pattern] of [['end_plan', /plan was ended/], ['revoke_sessions', /signed out everywhere/], ['grant_voucher', /voucher was added/]]) {
    const { status, notices } = await run({ ...base, action });
    assert.equal(status, 200, action);
    assert.equal(notices.length, 1, action);
    assert.match(notices[0].title, pattern, action);
  }
});
test('the admin reason is never put in the notice', async () => {
  const { notices } = await run({ ...base, reason: 'Suspected chargeback fraud', action: 'suspend',days:7 });
  assert.ok(!/fraud|chargeback/i.test(notices[0].title + notices[0].body));
});
test('support fixes (device, connection, email) are announced and need an item id', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  for (const [body, pattern] of [[{ action: 'end_device', id }, /device was signed out/], [{ action: 'revoke_mt_link', id }, /connection was ended/], [{ action: 'verify_email' }, /email was verified/]]) {
    const { status, notices } = await run({ ...base, ...body });
    assert.equal(status, 200, body.action);
    assert.match(notices[0].title, pattern, body.action);
  }
  assert.equal((await run({ ...base, action: 'end_device', id: 'nope' })).status, 400);
});
