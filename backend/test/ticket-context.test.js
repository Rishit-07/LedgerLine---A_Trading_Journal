import test from 'node:test';
import assert from 'node:assert/strict';
import { ticketContext } from '../src/ticket-context.js';

const auth = { getUser: async () => ({ email: 'a@b.co', emailVerified: true, disabled: false, metadata: { lastSignInTime: 'x' } }), getUserByEmail: async () => ({ uid: 'u9', email: 'a@b.co', metadata: {} }) };
const pool = (fail = () => false) => ({ query: async (sql) => {
  if (fail(sql)) throw new Error('missing table');
  if (sql.includes('FROM report_subscriptions')) return { rows: [{ plan: 'pro', valid_until: new Date(Date.now() + 864e5) }] };
  if (sql.includes('FROM support_tickets')) return { rows: [{ id: '3', subject: 's', topic: 'Bug', status: 'open' }] };
  if (sql.includes('FROM trades')) return { rows: [{ trades: 12, mt_links: 1, ai_runs_month: 0 }] };
  return { rows: [] };
} });

test('context gathers the account, plan and usage', async () => {
  const c = await ticketContext(pool(), auth, { userId: 'u1', email: null });
  assert.equal(c.found, true);
  assert.equal(c.plan, 'pro');
  assert.equal(c.usage.trades, 12);
  assert.equal(c.account.email, 'a@b.co');
});
test('a missing table hides only its own section', async () => {
  const c = await ticketContext(pool((sql) => sql.includes('import_batches')), auth, { userId: 'u1' });
  assert.deepEqual(c.imports, []);
  assert.equal(c.plan, 'pro');
});
test('a visitor is matched to an account by email, and unknown emails are not found', async () => {
  assert.equal((await ticketContext(pool(), auth, { email: 'a@b.co' })).uid, 'u9');
  const none = { getUserByEmail: async () => { throw new Error('no'); } };
  assert.equal((await ticketContext(pool(), none, { email: 'x@y.z' })).found, false);
});
test('the browser trail, failed requests and page notes survive cleaning, trimmed', async () => {
  const { cleanDiagnostics } = await import('../src/support-tickets.js');
  const out = cleanDiagnostics({ trail: Array(30).fill('x'.repeat(300)), failedRequests: ['GET /api/a 500'], pageNotes: ['Could not load'], heading: 'Journal', secret: 'no' });
  assert.equal(out.trail.length, 15);
  assert.equal(out.trail[0].length, 120);
  assert.deepEqual(out.failedRequests, ['GET /api/a 500']);
  assert.equal(out.heading, 'Journal');
  assert.equal(out.secret, undefined);
});
