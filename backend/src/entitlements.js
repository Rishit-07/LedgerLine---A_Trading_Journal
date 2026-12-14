// The single place that answers "what plan does this account have right now?".
// Mentor and billing code call this; they never read provider tables directly.
// Billing may change how the answer is computed, but not this shape.
import { GRACE_DAYS } from './billing-config.js';
export const PLAN_RANK = { free: 0, pro: 1, mentor: 2 };

export const planGraceCutoff = (now) => new Date(now.getTime() - GRACE_DAYS * 864e5);

export const planGraceCutoffSql = `now() - make_interval(hours=>${GRACE_DAYS * 24})`;

// Pass only trusted SQL expressions here, never a request value. Bind account IDs as parameters.
export const mentorEntitlementExistsSql = (userIdExpression, cutoffExpression = planGraceCutoffSql) =>
  `EXISTS(SELECT 1 FROM mentor_entitlements e WHERE e.user_id=${userIdExpression}
    AND e.active AND (e.expires_at IS NULL OR e.expires_at>${cutoffExpression}))`;

/* A sponsored seat: an active place in a mentor space whose owner has a live, verified Mentor plan.
   It covers the space only (joining, taking part, sharing progress). It is never stored, so it ends the moment the
   student leaves or is removed, or the space or the mentor plan stops. It does not make the account Pro. */
export const sponsoredSeatExistsSql = (userIdExpression, cutoffExpression = planGraceCutoffSql) =>
  `EXISTS(SELECT 1 FROM space_memberships sm JOIN spaces sp ON sp.id=sm.space_id
    WHERE sm.student_id=${userIdExpression} AND sm.status='active' AND sp.status='active'
    AND ${mentorEntitlementExistsSql('sp.owner_id', cutoffExpression)}
    AND EXISTS(SELECT 1 FROM mentor_verifications mv WHERE mv.user_id=sp.owner_id AND mv.status='approved'))`;

export async function activePlan(pool, userId, now = new Date()) {
  // A paid period keeps working for a short grace after it ends, so a late renewal does not lock anyone out mid-session.
  const cutoff = planGraceCutoff(now);
  const { rows: [row] } = await pool.query(
    `SELECT
       ${mentorEntitlementExistsSql('$1', '$2')} AS mentor,
       (SELECT expires_at FROM mentor_entitlements WHERE user_id=$1 AND active AND (expires_at IS NULL OR expires_at>$2)) AS mentor_until,
       (SELECT max(valid_until) FROM report_subscriptions WHERE user_id=$1 AND valid_until>$2) AS pro_until`,
    [userId, cutoff]);
  const plan = row?.mentor ? 'mentor' : row?.pro_until ? 'pro' : 'free';
  return { plan, validUntil: row?.pro_until ?? null, expiresAt: (plan === 'mentor' ? row?.mentor_until : row?.pro_until) ?? null };
}

/** True when the account may use a mentor space as a student: Pro or Mentor, or a sponsored seat. */
export async function hasSponsoredSeat(pool, userId, now = new Date()) {
  const { rows: [row] } = await pool.query(`SELECT ${sponsoredSeatExistsSql('$1', '$2')} AS seat`, [userId, planGraceCutoff(now)]);
  return Boolean(row?.seat);
}
export async function hasSpaceAccess(pool, userId, now = new Date()) {
  return await hasPlan(pool, userId, 'pro', now) || hasSponsoredSeat(pool, userId, now);
}

/** True when the account's plan is at least `needed` ('pro' or 'mentor'). A mentor plan includes Pro. */
export async function hasPlan(pool, userId, needed, now) {
  return PLAN_RANK[(await activePlan(pool, userId, now)).plan] >= PLAN_RANK[needed];
}
