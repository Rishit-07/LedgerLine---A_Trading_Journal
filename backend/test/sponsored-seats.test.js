// A sponsored seat is never stored: it exists only while a student holds an active place in a space whose owner
// has a live, verified Mentor plan. Real Postgres; runs only when BILLING_TEST_DATABASE_URL has every migration applied.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { activePlan, hasSpaceAccess, hasSponsoredSeat } from '../src/entitlements.js';
import { SPONSORED_SEATS, GRACE_DAYS } from '../src/billing-config.js';

const url = process.env.BILLING_TEST_DATABASE_URL;
const DAY = 864e5;

test('sponsored seats follow the space and the mentor plan', { skip: !url }, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const id = () => `seat-${randomUUID()}`;
  const mentor = id(), student = id(), other = id();
  const now = new Date();
  try {
    for (const uid of [mentor, student, other]) await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [uid]);
    await pool.query("INSERT INTO mentor_verifications(user_id,status) VALUES($1,'approved')", [mentor]);
    await pool.query('INSERT INTO mentor_entitlements(user_id,active,expires_at) VALUES($1,true,$2)', [mentor, new Date(now.getTime() + 30 * DAY)]);
    const { rows: [space] } = await pool.query("INSERT INTO spaces(owner_id,name,description,member_cap) VALUES($1,'Test','About',$2) RETURNING id", [mentor, SPONSORED_SEATS]);
    const seat = (status) => pool.query("INSERT INTO space_memberships(space_id,student_id,status,consent_version) VALUES($1,$2,$3,'t') ON CONFLICT DO NOTHING", [space.id, student, status]);
    const setStatus = (status) => pool.query('UPDATE space_memberships SET status=$2 WHERE student_id=$1', [student, status]);

    assert.equal(await hasSpaceAccess(pool, student, now), false, 'no membership, no seat');
    await seat('waitlist');
    assert.equal(await hasSponsoredSeat(pool, student, now), false, 'a waitlisted student has no seat yet');
    await setStatus('active');
    assert.equal(await hasSponsoredSeat(pool, student, now), true, 'active member of a paid, verified space has a seat');
    assert.equal(await hasSponsoredSeat(pool, other, now), false, 'someone else does not');
    assert.equal((await activePlan(pool, student, now)).plan, 'free', 'a seat covers the space only; the account stays Free');

    for (const status of ['paused', 'left', 'removed']) { await setStatus(status); assert.equal(await hasSponsoredSeat(pool, student, now), false, status); }
    await setStatus('active');

    await pool.query("UPDATE spaces SET status='frozen' WHERE id=$1", [space.id]);
    assert.equal(await hasSponsoredSeat(pool, student, now), false, 'a frozen space gives no seat');
    await pool.query("UPDATE spaces SET status='active' WHERE id=$1", [space.id]);

    await pool.query("UPDATE mentor_verifications SET status='revoked' WHERE user_id=$1", [mentor]);
    assert.equal(await hasSponsoredSeat(pool, student, now), false, 'an unverified mentor cannot sponsor');
    await pool.query("UPDATE mentor_verifications SET status='approved' WHERE user_id=$1", [mentor]);

    const afterGrace = new Date(now.getTime() + (30 + GRACE_DAYS + 1) * DAY);
    assert.equal(await hasSponsoredSeat(pool, student, new Date(now.getTime() + (30 + GRACE_DAYS - 1) * DAY)), true, 'still covered during the grace period');
    assert.equal(await hasSponsoredSeat(pool, student, afterGrace), false, 'ends once the mentor plan has lapsed past the grace period');
    await pool.query('UPDATE mentor_entitlements SET active=false WHERE user_id=$1', [mentor]);
    assert.equal(await hasSponsoredSeat(pool, student, now), false, 'ends when the mentor plan is ended');

    await pool.query('UPDATE mentor_entitlements SET active=true WHERE user_id=$1', [mentor]);
    await pool.query('INSERT INTO report_subscriptions(user_id,plan,valid_until) VALUES($1,$2,$3)', [other, 'pro', new Date(now.getTime() + 5 * DAY)]);
    assert.equal(await hasSpaceAccess(pool, other, now), true, 'a paying Pro student still has access');
  } finally {
    const ids = [mentor, student, other];
    await pool.query('DELETE FROM report_subscriptions WHERE user_id = ANY($1)', [ids]);
    await pool.query('DELETE FROM mentor_entitlements WHERE user_id = ANY($1)', [ids]);
    await pool.query('DELETE FROM mentor_verifications WHERE user_id = ANY($1)', [ids]);
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid = ANY($1)', [ids]);
    await pool.end();
  }
});

test('a Mentor plan covers 20 student seats', () => assert.equal(SPONSORED_SEATS, 20));
