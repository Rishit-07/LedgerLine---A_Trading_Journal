// Rewards: vouchers for a free month of Pro (earned from streak badges) and certificates for earned badges.
import { readJson, send } from './http.js';
import { notify } from './notifications.js';
import { activePlan } from './entitlements.js';
import { VOUCHER_BADGES, DISCOUNT_BADGES, VOUCHER_CLAIM_DAYS, VOUCHER_PRO_MONTHS, GRACE_DAYS, REWARD_DISCOUNT_PERCENT, REWARD_DISCOUNT_USE_DAYS } from './billing-config.js';
import { certificatePdf, certificateNumber } from './certificate-pdf.js';

const day = (value) => new Date(value).toISOString().slice(0, 10);

/** Issue a voucher for every voucher badge the account has earned and not yet been given one for. Safe to run any time. */
export async function issueVouchers(pool, uid, now = new Date(), notifyUser = true) {
  const { rows } = await pool.query(
    `INSERT INTO reward_vouchers (user_id, badge_key, reward, issued_at, expires_at)
       SELECT e.user_id, e.badge_key, CASE WHEN e.badge_key = ANY($5) THEN 'pro_discount' ELSE 'pro_month' END, $2::timestamptz, $2::timestamptz + $4 * interval '1 day'
       FROM badges_earned e WHERE e.user_id = $1 AND e.badge_key = ANY($3)
     ON CONFLICT (user_id, badge_key) DO NOTHING RETURNING id, badge_key, reward, expires_at`,
    [uid, now, VOUCHER_BADGES, VOUCHER_CLAIM_DAYS, DISCOUNT_BADGES]);
  if (notifyUser) {
    for (const v of rows) {
      const off = v.reward === 'pro_discount';
      await notify(pool, uid, 'rewards', { title: off ? `You earned ${REWARD_DISCOUNT_PERCENT}% off Pro` : 'You earned a free month of Pro', body: off ? `Claim it before ${day(v.expires_at)}. It takes ${REWARD_DISCOUNT_PERCENT}% off one Pro payment.` : `Claim it before ${day(v.expires_at)}. It gives one month of Pro.`, target: '/rewards', dedupe: 'voucher:' + v.id, rewardUnlocked: String(v.id) }).catch(() => {});
    }
  }
  return rows;
}

/** The streak discount a checkout can use now: claimed, not past its use date, and not already held by a paid or still-open order. */
export async function usableDiscount(db, uid, at, lock = false) {
  const { rows: [v] } = await db.query(
    `SELECT v.id FROM reward_vouchers v WHERE v.user_id = $1 AND v.reward = 'pro_discount' AND v.claimed_at IS NOT NULL AND v.use_until > $2
       AND NOT EXISTS (SELECT 1 FROM report_checkouts c WHERE c.id = v.order_id AND (c.payment_state = 'paid' OR (c.payment_state IN ('waiting','confirming') AND c.expires_at > $2)))
     ORDER BY v.use_until LIMIT 1${lock ? ' FOR UPDATE OF v' : ''}`, [uid, at]);
  return v ?? null;
}

export function createRewardsApi(pool, { authenticate, now = () => new Date() }) {
  async function overview(uid) {
    const unlocked = await issueVouchers(pool, uid, now());
    const t = now();
    const [vouchers, badges, streak, profile] = await Promise.all([
      pool.query("SELECT v.id::text, v.badge_key, v.reward, c.name AS badge_name, v.issued_at, v.expires_at, v.claimed_at, v.pro_until, v.use_until, EXISTS (SELECT 1 FROM report_checkouts o WHERE o.id = v.order_id AND o.payment_state = 'paid') AS used FROM reward_vouchers v JOIN badge_catalog c ON c.key = v.badge_key WHERE v.user_id = $1 ORDER BY v.issued_at DESC", [uid]),
      pool.query(`SELECT c.key, c.category, c.name, c.description, c.target, c.unit, c.icon_path AS "iconPath", e.earned_at AS "earnedAt"
                  FROM badge_catalog c LEFT JOIN badges_earned e ON e.user_id = $1 AND e.badge_key = c.key
                  WHERE c.category <> 'Community' OR e.earned_at IS NOT NULL ORDER BY (e.earned_at IS NULL), c.position`, [uid]),
      pool.query('SELECT current, best FROM streak_state WHERE user_id = $1', [uid]),
      pool.query('SELECT display_name FROM user_profile WHERE user_id = $1', [uid]),
    ]);
    const next = await pool.query(
      `SELECT c.key, c.name, c.target FROM badge_catalog c WHERE c.key = ANY($2) AND NOT EXISTS (SELECT 1 FROM reward_vouchers v WHERE v.user_id = $1 AND v.badge_key = c.key) ORDER BY c.target LIMIT 1`, [uid, VOUCHER_BADGES]);
    return {
      rule: { proMonths: VOUCHER_PRO_MONTHS, claimDays: VOUCHER_CLAIM_DAYS, badges: VOUCHER_BADGES, discountBadges: DISCOUNT_BADGES, discountPercent: REWARD_DISCOUNT_PERCENT, discountUseDays: REWARD_DISCOUNT_USE_DAYS },
      streak: streak.rows[0] ?? { current: 0, best: 0 },
      nextVoucher: next.rows[0] ?? null,
      name: profile.rows[0]?.display_name ?? null,
      vouchers: vouchers.rows.map((v) => ({ ...v, status: v.reward === 'pro_discount' ? (v.used ? 'used' : v.claimed_at ? (new Date(v.use_until) > t ? 'ready' : 'expired') : new Date(v.expires_at) <= t ? 'expired' : 'available') : v.claimed_at ? 'claimed' : new Date(v.expires_at) <= t ? 'expired' : 'available' })),
      certificates: badges.rows,
      ...(unlocked.length ? { newlyUnlocked: unlocked.map((v) => String(v.id)) } : {}),
    };
  }

  async function claim(claims, id, res) {
    const db = await pool.connect();
    let until, badgeName, useUntil;
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,21))', [claims.uid]);
      const { rows: [v] } = await db.query('SELECT v.*, c.name AS badge_name FROM reward_vouchers v JOIN badge_catalog c ON c.key = v.badge_key WHERE v.id::text = $1 AND v.user_id = $2 FOR UPDATE OF v', [id, claims.uid]);
      if (!v) { await db.query('ROLLBACK'); return send(res, 404, { error: 'Reward not found.' }); }
      if (v.claimed_at) { await db.query('ROLLBACK'); return send(res, 409, { error: 'You already claimed this reward.' }); }
      if (new Date(v.expires_at) <= now()) { await db.query('ROLLBACK'); return send(res, 410, { error: 'This reward has expired.' }); }
      if (v.reward === 'pro_discount') {
        useUntil = new Date(now().getTime() + REWARD_DISCOUNT_USE_DAYS * 864e5);
        await db.query('UPDATE reward_vouchers SET claimed_at = $2, use_until = $3 WHERE id = $1', [v.id, now(), useUntil]);
        await db.query('COMMIT');
        badgeName = v.badge_name;
      } else {
      // A Mentor plan already includes Pro, so claiming would waste the reward. Keep it for later instead.
      if ((await activePlan(db, claims.uid, now())).plan === 'mentor') { await db.query('ROLLBACK'); return send(res, 409, { error: 'Your Mentor plan already includes Pro. Claim this when you are not on Mentor, before it expires.' }); }
      const { rows: [s] } = await db.query(
        `INSERT INTO report_subscriptions (user_id, plan, valid_until) VALUES ($1, 'pro', $2::timestamptz + make_interval(months => $3))
         ON CONFLICT (user_id) DO UPDATE SET plan = 'pro', valid_until = greatest(report_subscriptions.valid_until, $2::timestamptz) + make_interval(months => $3)
         RETURNING valid_until`, [claims.uid, now(), VOUCHER_PRO_MONTHS]);
      until = s.valid_until; badgeName = v.badge_name;
      await db.query('UPDATE reward_vouchers SET claimed_at = $2, pro_until = $3 WHERE id = $1', [v.id, now(), until]);
      await db.query('COMMIT');
      }
    } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; } finally { db.release(); }
    if (useUntil) {
      await notify(pool, claims.uid, 'rewards', { title: `${REWARD_DISCOUNT_PERCENT}% off Pro is ready`, body: `It is applied to your next Pro payment in Billing until ${day(useUntil)}.`, target: '/billing', dedupe: 'voucher-ready:' + id }).catch(() => {});
      return send(res, 200, { claimed: true, discountPercent: REWARD_DISCOUNT_PERCENT, useUntil, badge: badgeName });
    }
    await notify(pool, claims.uid, 'rewards', { title: 'Your free month of Pro is active', body: `Pro runs until ${day(until)}, then you are back on your normal plan.`, target: '/billing', dedupe: 'voucher-claimed:' + id }).catch(() => {});
    send(res, 200, { claimed: true, proUntil: until, badge: badgeName });
  }

  /** Scheduled: give vouchers to anyone who earned the badge, warn 3 days before one expires, and say when a claimed month is ending or over. */
  async function sweep() {
    const t = now();
    const { rows: owed } = await pool.query(
      'SELECT DISTINCT e.user_id FROM badges_earned e WHERE e.badge_key = ANY($1) AND NOT EXISTS (SELECT 1 FROM reward_vouchers v WHERE v.user_id = e.user_id AND v.badge_key = e.badge_key) LIMIT 200', [VOUCHER_BADGES]);
    for (const { user_id } of owed) await issueVouchers(pool, user_id, t).catch(() => {});
    const { rows: soon } = await pool.query("SELECT id::text, user_id, reward, expires_at FROM reward_vouchers WHERE claimed_at IS NULL AND expires_at > $1 AND expires_at <= $1::timestamptz + interval '3 days' LIMIT 200", [t]);
    for (const v of soon) await notify(pool, v.user_id, 'rewards', { title: v.reward === 'pro_discount' ? `Your ${REWARD_DISCOUNT_PERCENT}% off Pro expires soon` : 'Your free month of Pro expires soon', body: `Claim it before ${day(v.expires_at)} or it is gone.`, target: '/rewards', dedupe: 'voucher-soon:' + v.id }).catch(() => {});
    const { rows: claimed } = await pool.query("SELECT id::text, user_id, pro_until FROM reward_vouchers WHERE reward = 'pro_month' AND claimed_at IS NOT NULL AND pro_until > $1::timestamptz - interval '40 days' AND pro_until <= $1::timestamptz + interval '3 days' LIMIT 200", [t]);
    for (const v of claimed) {
      const left = (new Date(v.pro_until) - t) / 864e5;
      if (left > 0) await notify(pool, v.user_id, 'rewards', { title: 'Your free month of Pro ends soon', body: `It ends on ${day(v.pro_until)}. Extend in Billing to keep Pro.`, target: '/billing', dedupe: 'voucher-ending:' + v.id }).catch(() => {});
      else if (left <= -GRACE_DAYS && (await activePlan(pool, v.user_id, t)).plan === 'free') await notify(pool, v.user_id, 'rewards', { title: 'You are back on the Free plan', body: 'Your free month of Pro has ended. Your journal and data are kept.', target: '/billing', dedupe: 'voucher-ended:' + v.id }).catch(() => {});
    }
  }

  async function handler(req, res) {
    const claims = await authenticate(req, res);
    if (!claims) return;
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.endsWith('/certificate')) {
        const key = String(url.searchParams.get('badge') ?? '').slice(0, 40);
        const { rows: [badge] } = await pool.query(
          `SELECT c.key, c.category, c.name, c.description, c.icon_path, e.earned_at FROM badges_earned e JOIN badge_catalog c ON c.key = e.badge_key WHERE e.user_id = $1 AND e.badge_key = $2`, [claims.uid, key]);
        if (!badge) return send(res, 404, { error: 'Earn this badge to get its certificate.' });
        const { rows: [p] } = await pool.query('SELECT display_name FROM user_profile WHERE user_id = $1', [claims.uid]);
        const pdf = await certificatePdf({ uid: claims.uid, name: p?.display_name, badge, earnedAt: badge.earned_at });
        return send(res, 200, { pdf: pdf.toString('base64'), filename: `ledgerline-certificate-${badge.key}.pdf`, number: certificateNumber(claims.uid, badge.key) });
      }
      if (req.method === 'GET') return send(res, 200, await overview(claims.uid));
      const { error, data } = await readJson(req, 2048);
      if (error || data?.action !== 'claim' || typeof data.id !== 'string') return send(res, typeof error === 'number' ? error : 400, { error: 'Choose a reward to claim.' });
      return await claim(claims, data.id.slice(0, 60), res);
    } catch (error) {
      console.error('Rewards request failed (' + (error?.code ?? 'unknown') + ').');
      send(res, 503, { error: 'Rewards are unavailable right now.' });
    }
  }
  return { handler, sweep };
}
