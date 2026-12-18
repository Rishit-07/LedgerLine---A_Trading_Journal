process.env.REVIEWER_EMAIL = 'ticket-fb-admin@example.test';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createTicketApi } from '../src/support-tickets.js';

const database = process.env.BILLING_TEST_DATABASE_URL;
function call(handler, method, url, body) {
  const request = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  Object.assign(request, { method, url, headers: { 'content-type': 'application/json' } });
  return new Promise((resolve) => {
    let status = 0; const headers = {};
    handler(request, { setHeader() {}, writeHead(code) { status = code; }, end(text) { resolve({ status, body: text ? JSON.parse(text) : null }); } });
  });
}

test('resolved tickets take a yes/no answer, "no" reopens, and the summary counts it', { skip: !database }, async () => {
  const pool = new pg.Pool({ connectionString: database });
  const uid = 'fb-' + randomUUID();
  let who = { uid, email: 'cust@example.test', email_verified: true };
  const api = createTicketApi(pool, {}, { authenticate: async () => who, auth: {} });
  try {
    await pool.query("INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)", [uid]);
    const { rows: [t] } = await pool.query("INSERT INTO support_tickets(user_id,email,topic,priority,subject,status,diagnostics) VALUES($1,'cust@example.test','Bug','Normal','x','resolved',$2) RETURNING id", [uid, JSON.stringify({ page: '/journal', failedRequests: ['10:00:00 GET /api/trades 500'] })]);
    assert.equal((await call(api.mine, 'POST', '/api/tickets', { action: 'feedback', id: String(t.id) })).status, 400);
    const no = await call(api.mine, 'POST', '/api/tickets', { action: 'feedback', id: String(t.id), solved: false });
    assert.equal(no.body.reopened, true);
    const { rows: [after] } = await pool.query('SELECT status, solved FROM support_tickets WHERE id=$1', [t.id]);
    assert.deepEqual([after.status, after.solved], ['open', false]);
    // Not resolved any more, so a second answer is refused.
    assert.equal((await call(api.mine, 'POST', '/api/tickets', { action: 'feedback', id: String(t.id), solved: true })).status, 404);
    who = { uid: 'admin', email: 'ticket-fb-admin@example.test', email_verified: true, mfa: true };
    const sum = await call(api.admin, 'GET', '/api/ticket-admin?summary=1');
    assert.equal(sum.status, 200);
    assert.ok(sum.body.pages.some((p) => p.page === '/journal'));
    assert.ok(sum.body.failing.some((f) => f.call === 'GET /api/trades 500'));
    assert.ok(sum.body.feedback.not_fixed >= 1);
    const list = await call(api.admin, 'GET', '/api/ticket-admin');
    assert.equal(list.body.items.find((i) => i.id === String(t.id)).unanswered, true);
  } finally {
    await pool.query('DELETE FROM support_tickets WHERE user_id=$1', [uid]);
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=$1', [uid]);
    await pool.end();
  }
});
