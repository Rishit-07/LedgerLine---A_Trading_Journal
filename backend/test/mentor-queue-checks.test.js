import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { mentorVerification } from '../src/mentor-verification.js';

process.env.REVIEWER_EMAIL = 'review@example.test';
const reviewer = { uid: 'reviewer', email: 'review@example.test', email_verified: true, mfa: true };
const row = { id: 'app-1', user_id: 'u1', status: 'pending', display_name: 'Example', full_name: 'Example Applicant', email: 'a@example.test', submitted_at: new Date().toISOString(), bio: 'I guarantee profit to every student who joins my weekly journal review sessions and follows the plan.', evidence_links: ['https://example.test/x'], sebi_registered: false, live_photo: null, photo: null };

function pool() {
  return { async query(sql) {
    if (sql.startsWith('SELECT id,display_name')) return { rows: [{ id: 'app-1', display_name: 'Example', status: 'pending', has_live_photo: false, documents: 0 }] };
    if (sql.startsWith('SELECT status,count')) return { rows: [{ status: 'pending', n: 1 }] };
    if (sql.includes('FROM mentor_verifications WHERE id::text=ANY')) return { rows: [row] };
    if (sql.startsWith('SELECT * FROM mentor_verifications')) return { rows: [row] };
    if (sql.includes('JOIN mentor_verifications b')) return { rows: [{ id: 'app-1', n: 1 }] };
    return { rows: [] };
  } };
}
async function get(url) {
  const req = Object.assign(Readable.from([]), { method: 'GET', url, headers: {}, socket: { remoteAddress: '127.0.0.1' } });
  const res = { writeHead(code) { this.code = code; }, end(json) { this.body = JSON.parse(json); } };
  await mentorVerification(pool(), async () => reviewer, null, true)(req, res);
  return res;
}

test('the reviewer queue carries a summary of the automatic checks for each application', async () => {
  const res = await get('/api/mentor-review?status=pending');
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.items[0].triage, { level: 'review', high: 5, warn: 0 });
});

test('an opened record lists every flag and the checks that passed', async () => {
  const res = await get('/api/mentor-review?id=app-1');
  assert.equal(res.code, 200);
  assert.equal(res.body.checks.level, 'review');
  const text = res.body.checks.flags.map((f) => f.text).join(' | ');
  assert.match(text, /“guarantee”/); assert.match(text, /live camera photo/); assert.match(text, /1 other application\b/);
});
