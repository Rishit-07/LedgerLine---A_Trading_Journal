// A mentor sees a student's screen and, with Level 3, their journal. Real Postgres (BILLING_TEST_DATABASE_URL, all migrations applied).
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createMentorToolsApi } from '../src/mentor-tools.js';

const url = process.env.BILLING_TEST_DATABASE_URL;

test('mentor view of a student respects consent levels and is logged', { skip: !url }, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const q = async (sql, v) => (await pool.query(sql, v)).rows;
  const [mentor, student, other] = ['mv-m-', 'mv-s-', 'mv-o-'].map((p) => p + randomUUID());
  for (const u of [mentor, student, other]) await q('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [u]);
  await q("INSERT INTO mentor_verifications(user_id,status) VALUES($1,'approved')", [mentor]);
  const [{ id: space }] = await q("INSERT INTO spaces(owner_id,name,description) VALUES($1,'Process lab','test') RETURNING id", [mentor]);
  const [{ id: membership }] = await q("INSERT INTO space_memberships(space_id,student_id,status,consent_version) VALUES($1,$2,'active','2026-12') RETURNING id", [space, student]);
  const [{ id: trade }] = await q("INSERT INTO trades(user_id,market,symbol,side,setup,opened_at,closed_at,r_multiple) VALUES($1,'futures','NIFTY','long','Breakout',now()-interval '2 hours',now()-interval '1 hour',1.5) RETURNING id", [student]);
  await q("INSERT INTO journal_entries(user_id,trade_id,date,note,mood) VALUES($1,$2,current_date,'Waited for the retest','calm')", [student, trade]);
  const api = createMentorToolsApi(pool, { authenticate: async () => null, plans: { hasPlan: async () => true } });
  try {
    // Level 1 only: process numbers, no journal.
    let v = await api.studentView({ id: space, status: 'active' }, mentor, membership);
    assert.equal(v.journal, 'not_shared');
    assert.equal(v.stats.results, 'not_shared');
    assert.ok(Array.isArray(v.stats.journal_dates_30));

    // Level 3 without Level 2: trades and notes, but no R.
    await q('UPDATE space_memberships SET level3=true WHERE id=$1', [membership]);
    v = await api.studentView({ id: space, status: 'active' }, mentor, membership);
    assert.equal(v.journal.trades[0].symbol, 'NIFTY');
    assert.equal('r' in v.journal.trades[0], false);
    assert.equal(v.journal.entries[0].note, 'Waited for the retest');

    // Level 2 too: R appears.
    await q('UPDATE space_memberships SET level2=true WHERE id=$1', [membership]);
    v = await api.studentView({ id: space, status: 'active' }, mentor, membership);
    assert.equal(v.journal.trades[0].r, 1.5);

    // Every view is logged where the student can read it.
    const seen = await q("SELECT what FROM mentor_view_audit WHERE student_id=$1 ORDER BY id", [student]);
    assert.deepEqual(seen.map((r) => r.what), ['student', 'journal', 'journal']);

    // Someone who is not a sharing student of this space is refused, and so is a student who stops sharing.
    await assert.rejects(api.studentView({ id: space, status: 'active' }, mentor, randomUUID()), /not sharing/);
    await q("UPDATE space_memberships SET status='left' WHERE id=$1", [membership]);
    await assert.rejects(api.studentView({ id: space, status: 'active' }, mentor, membership), /not sharing/);
  } finally {
    await q('DELETE FROM spaces WHERE id=$1', [space]);
    await q('DELETE FROM mentor_verifications WHERE user_id=$1', [mentor]);
    await q('DELETE FROM ledgerline_accounts WHERE firebase_uid=ANY($1)', [[mentor, student, other]]);
    await pool.end();
  }
});
