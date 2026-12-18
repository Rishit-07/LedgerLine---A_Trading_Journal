// Admin: every account, filterable by plan, with the controls an operator needs. Reviewer only.
// All changes run in one transaction with an append-only audit row, and each needs a written reason.
import { notify } from './notifications.js';
import { reviewer } from './mentor-verification.js';
import { readJson, send } from './http.js';
import { GRACE_DAYS, VOUCHER_CLAIM_DAYS } from './billing-config.js';
import { invoicePdf } from './billing-ledger.js';
import { queuePlanCelebration } from './plan-celebrations.js';
import { MODERATION_ACTIONS, moderationAccount, activeModerationView, moderationChange } from './account-moderation.js';
import { encryptField, decryptField } from './field-crypto.js';
import { ticketContext } from './ticket-context.js';
import { createAccountsApi } from './metatrader-accounts.js';

const PAGE_SIZE = 25;
const PLANS = ['free', 'pro', 'mentor'];
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const like = (value) => '%' + value.replace(/[\\%_]/g, '\\$&') + '%';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const MAX_GRANT_DAYS = 366;
// Hands-on fixes for a customer's data and connections. Each needs a reason, is audited, and tells the customer.
// Sections of the audit log. A section is a list of LIKE patterns on the action name.
export const AUDIT_SECTIONS = {
  plans: ['user_grant', 'user_grant_voucher', 'user_revoke_voucher', 'user_end_plan', 'user_end_pro', 'user_end_mentor'],
  moderation: ['user_block', 'user_suspend', 'user_ban', 'user_restore_access', 'user_unsuspend'],
  fixes: ['user_undo_import', 'user_revoke_mt_link', 'user_end_device', 'user_verify_email', 'user_revoke_sessions'],
  notes: ['user_note'],
  tickets: ['ticket_%'],
  mentors: ['mentor_%'],
  chat: ['chat_%'],
  events: ['event_%'],
  billing: ['billing_%'],
  newsletter: ['newsletter_%'],
};
const SUPPORT_ACTIONS = ['undo_import', 'revoke_mt_link', 'end_device', 'verify_email'];

// The same rule as activePlan() in entitlements.js, written once as SQL so a list of accounts needs one query.
const PLAN_SQL = `
  WITH u AS (
    SELECT a.firebase_uid AS uid, a.created_at, p.display_name, p.onboarded_at,
      CASE WHEN to_jsonb(a)->>'moderation_kind'='suspend'
        AND (to_jsonb(a)->>'moderation_until')::timestamptz<=statement_timestamp()
        THEN NULL ELSE to_jsonb(a)->>'moderation_kind' END AS moderation_kind,
      CASE
        WHEN EXISTS (SELECT 1 FROM mentor_entitlements m WHERE m.user_id = a.firebase_uid AND m.active AND (m.expires_at IS NULL OR m.expires_at > $1)) THEN 'mentor'
        WHEN EXISTS (SELECT 1 FROM report_subscriptions s WHERE s.user_id = a.firebase_uid AND s.valid_until > $1) THEN 'pro'
        ELSE 'free'
      END AS plan,
      (SELECT max(valid_until) FROM report_subscriptions s WHERE s.user_id = a.firebase_uid) AS pro_until
    FROM ledgerline_accounts a LEFT JOIN user_profile p ON p.user_id = a.firebase_uid
  )`;

export function createAdminUsersApi(pool, { authenticate, auth, now = () => new Date() }) {
  const cutoff = () => new Date(now().getTime() - GRACE_DAYS * 864e5);

  async function emailsFor(uids) {
    const out = new Map();
    if (!uids.length) return out;
    try {
      const { users } = await auth.getUsers(uids.map((uid) => ({ uid })));
      for (const user of users) out.set(user.uid, { email: user.email ?? null, disabled: user.disabled === true, lastSignIn: user.metadata?.lastSignInTime ?? null, verified: user.emailVerified === true });
    } catch { /* Firebase unreachable: the list still shows names and plans */ }
    return out;
  }

  async function list(url, response) {
    const plan = PLANS.includes(url.searchParams.get('plan')) ? url.searchParams.get('plan') : null;
    const q = clean(url.searchParams.get('q'), 100);
    const page = Math.max(1, Math.min(10_000, Number.parseInt(url.searchParams.get('page'), 10) || 1));
    let uidFromEmail = null;
    if (q.includes('@')) {
      try { uidFromEmail = (await auth.getUserByEmail(q)).uid; } catch { /* no such account */ }
    }
    const match = q ? [like(q), uidFromEmail ?? q] : [null, null];
    const { rows } = await pool.query(
      `${PLAN_SQL}
       SELECT uid, created_at, display_name, onboarded_at IS NOT NULL AS onboarded, plan, pro_until, count(*) OVER() AS total
       FROM u WHERE ($2::text IS NULL OR plan = $2) AND ($3::text IS NULL OR display_name ILIKE $3 OR uid = $4)
       ORDER BY created_at DESC, uid LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
      [cutoff(), plan, match[0], match[1]]);
    const { rows: counts } = await pool.query(`${PLAN_SQL} SELECT plan, count(*)::int AS n FROM u GROUP BY plan`, [cutoff()]);
    const byPlan = Object.fromEntries(PLANS.map((name) => [name, counts.find((row) => row.plan === name)?.n ?? 0]));
    const people = await emailsFor(rows.map((row) => row.uid));
    const total = rows[0] ? Number(rows[0].total) : 0;
    send(response, 200, {
      page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), total,
      counts: { all: byPlan.free + byPlan.pro + byPlan.mentor, ...byPlan },
      items: rows.map((row) => ({
        uid: row.uid, name: row.display_name, createdAt: row.created_at, onboarded: row.onboarded, plan: row.plan, proUntil: row.pro_until, moderationKind:row.moderation_kind,
        email: people.get(row.uid)?.email ?? null, disabled: people.get(row.uid)?.disabled ?? false, lastSignIn: people.get(row.uid)?.lastSignIn ?? null,
      })),
    });
  }

  async function detail(uid, response) {
    const { rows: [row] } = await pool.query(`${PLAN_SQL} SELECT * FROM u WHERE uid = $2`, [cutoff(), uid]);
    if (!row) return send(response, 404, { error: 'No account with that id.' });
    const people = await emailsFor([uid]);
    const person = people.get(uid) ?? {};
    const [orders, stats, mentor, notes, mentorUntil, vouchers, restriction, history, support] = await Promise.all([
      pool.query(`SELECT c.id::text, c.plan, c.method, c.months, c.price_usd_cents, c.payment_state, c.paid_until, c.created_at, c.intro_months > 0 AS discounted,
                    i.id::text AS invoice_id, i.transaction_id
                  FROM report_checkouts c LEFT JOIN billing_invoices i ON i.checkout_id = c.id AND i.transaction_id NOT LIKE 'manual-%' WHERE c.user_id = $1 ORDER BY c.created_at DESC LIMIT 50`, [uid]),
      pool.query(`SELECT
          (SELECT count(*) FROM trades WHERE user_id = $1)::int AS trades,
          (SELECT count(*) FROM support_tickets WHERE user_id = $1)::int AS tickets,
          (SELECT count(*) FROM mt_links WHERE user_id = $1 AND revoked_at IS NULL)::int AS mt_links,
          (SELECT count(*) FROM ai_tool_runs WHERE user_id = $1 AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC'))::int AS ai_runs_month`, [uid]),
      pool.query('SELECT id::text, status, submitted_at FROM mentor_verifications WHERE user_id = $1', [uid]),
      pool.query('SELECT id::text, author_id, body, created_at FROM admin_user_notes WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30', [uid]),
      pool.query('SELECT expires_at FROM mentor_entitlements WHERE user_id = $1 AND active', [uid]),
      pool.query('SELECT id::text, badge_key, issued_at, expires_at, claimed_at, pro_until FROM reward_vouchers WHERE user_id = $1 ORDER BY issued_at DESC', [uid]),
      moderationAccount(pool,uid),
      pool.query("SELECT action, detail, created_at FROM admin_audit_log WHERE target = $1 ORDER BY created_at DESC LIMIT 40", [uid]).then(r => r.rows).catch(() => []),
      ticketContext(pool, auth, { userId: uid }).catch(() => null),
    ]);
    send(response, 200, {
      account: {
        uid, email: person.email ?? null, name: row.display_name, createdAt: row.created_at, onboarded: row.onboarded_at != null,
        lastSignIn: person.lastSignIn ?? null, disabled: person.disabled ?? false, verified: person.verified ?? null,
        moderation: activeModerationView(restriction), moderationAvailable: restriction?.available === true,
      },
      plan: { plan: row.plan, proUntil: row.pro_until, mentorUntil: mentorUntil.rows[0]?.expires_at ?? null },
      stats: stats.rows[0], orders: orders.rows, vouchers: vouchers.rows, mentor: mentor.rows[0] ?? null,
      history, support: support && { devices: support.devices, imports: support.imports, mtLinks: support.mtLinks, otherTickets: support.otherTickets },
      notes: notes.rows.map(note => ({ ...note, body: decryptField(note.body) })),
    });
  }

  /** Tell the person what an admin did to their account. A failed notification never undoes the action. */
  const tell = (uid, kind, title, body, target = '/notifications') => notify(pool, uid, kind, { title, body, target, dedupe: `admin:${kind}:${uid}:${Date.now()}` }).catch(() => {});

  async function act(admin, data, response) {
    const uid = clean(data.uid, 128);
    const reason = clean(data.reason, 300);
    const action = data.action;
    if (!uid || !['grant', 'end_plan', 'end_pro', 'end_mentor', 'grant_voucher', 'revoke_voucher', 'revoke_sessions', 'note', 'unsuspend', ...SUPPORT_ACTIONS, ...MODERATION_ACTIONS].includes(action)) return send(response, 400, { error: 'Choose a valid action.' });
    if (action === 'note') {
      const body = clean(data.body, 1000);
      if (!body) return send(response, 400, { error: 'Write the note first.' });
      const db = await pool.connect();
      try {
        await db.query('BEGIN');
        if (!(await db.query('SELECT 1 FROM ledgerline_accounts WHERE firebase_uid = $1', [uid])).rowCount) { await db.query('ROLLBACK'); return send(response, 404, { error: 'No account with that id.' }); }
        await db.query('INSERT INTO admin_user_notes(user_id,author_id,body) VALUES($1,$2,$3)', [uid, admin.uid, encryptField(body)]);
        await db.query("INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,'user_note',$2,'{}')", [admin.uid, uid]);
        await db.query('COMMIT');
      } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; } finally { db.release(); }
      return send(response, 200, { saved: true });
    }
    if (reason.length < 5) return send(response, 400, { error: 'Write a reason of at least a few words. It goes in the audit log.' });
    if (uid === admin.uid && action !== 'grant') return send(response, 400, { error: 'You cannot do this to your own admin account.' });

    if (action === 'unsuspend') {
      if (!(await pool.query('SELECT 1 FROM ledgerline_accounts WHERE firebase_uid = $1', [uid])).rowCount) return send(response, 404, { error: 'No account with that id.' });
      // Firebase is the source of truth for sign-in. A disabled account cannot sign in or refresh; revoking tokens ends open sessions
      // (changes are refused straight away, plain page reads stop when the current hour-long token expires).
      await auth.updateUser(uid, { disabled: false });
      await pool.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)', [admin.uid, 'user_' + action, uid, JSON.stringify({ reason })]);
      await tell(uid, 'security', 'Your account was restored', 'A Ledgerline admin restored your account. You can sign in again.');
      return send(response, 200, { saved: true });
    }

    if (SUPPORT_ACTIONS.includes(action)) {
      if (!(await pool.query('SELECT 1 FROM ledgerline_accounts WHERE firebase_uid = $1', [uid])).rowCount) return send(response, 404, { error: 'No account with that id.' });
      const id = clean(data.id, 64);
      let detail = { reason }, title, message;
      if (action === 'verify_email') {
        await auth.updateUser(uid, { emailVerified: true });
        title = 'Your email was verified'; message = 'A Ledgerline admin marked your email as verified while helping you.';
      } else {
        if (!/^[0-9a-f-]{36}$/i.test(id)) return send(response, 400, { error: 'Choose the item to fix.' });
        detail.item = id;
        if (action === 'undo_import') {
          const out = await createAccountsApi(pool).actions.batch_delete(uid, { id });
          detail.tradesRemoved = out.removed;
          title = 'An import was undone'; message = `A Ledgerline admin undid one import while helping you. ${out.removed} trades from it were removed.`;
        } else if (action === 'revoke_mt_link') {
          const r = await pool.query('UPDATE mt_links SET revoked_at = now() WHERE id::text = $1 AND user_id = $2 AND revoked_at IS NULL', [id, uid]);
          if (!r.rowCount) return send(response, 404, { error: 'That connection is already gone.' });
          title = 'A MetaTrader connection was ended'; message = 'A Ledgerline admin ended one MetaTrader connection while helping you. You can create a new one in Settings.';
        } else {
          const r = await pool.query("UPDATE device_sessions SET status = 'revoked', ended_at = now() WHERE id::text = $1 AND user_id = $2 AND status IN ('active','pending')", [id, uid]);
          if (!r.rowCount) return send(response, 404, { error: 'That device is already signed out.' });
          title = 'A device was signed out'; message = 'A Ledgerline admin signed out one of your devices while helping you.';
        }
      }
      await pool.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)', [admin.uid, 'user_' + action, uid, JSON.stringify(detail)]);
      await tell(uid, 'security', title, message);
      return send(response, 200, { saved: true });
    }

    if (action === 'revoke_sessions') {
      if (!(await pool.query('SELECT 1 FROM ledgerline_accounts WHERE firebase_uid = $1', [uid])).rowCount) return send(response, 404, { error: 'No account with that id.' });
      await auth.revokeRefreshTokens(uid);
      await pool.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)', [admin.uid, 'user_revoke_sessions', uid, JSON.stringify({ reason })]);
      await tell(uid, 'security', 'You were signed out everywhere', 'A Ledgerline admin ended all your open sessions. Sign in again to continue.');
      return send(response, 200, { saved: true });
    }

    const isModeration=MODERATION_ACTIONS.has(action);
    const changedAt=isModeration?now():null;
    const change=isModeration?moderationChange(action,data.days,changedAt):null;
    if(isModeration&&!change)return send(response,400,{error:'Choose a suspension of 1 to 365 whole days.'});
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      // Serialize plan changes with paid checkout settlement and reward claims.
      if (['grant', 'end_plan', 'end_pro', 'end_mentor'].includes(action)) {
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,21))', [uid]);
      }
      if (!(await db.query('SELECT 1 FROM ledgerline_accounts WHERE firebase_uid = $1 FOR UPDATE', [uid])).rowCount) { await db.query('ROLLBACK'); return send(response, 404, { error: 'No account with that id.' }); }
      if (isModeration) {
        const prior=await moderationAccount(db,uid);
        if(!prior?.available) { await db.query('ROLLBACK'); return send(response,503,{error:'Moderation storage is not active yet.'}); }
        if(!prior.kind&&!change.kind) { await db.query('ROLLBACK'); return send(response,409,{error:'There is no active restriction to lift.'}); }
        await db.query('UPDATE ledgerline_accounts SET moderation_kind=$2,moderation_until=$3,moderation_changed_at=$4 WHERE firebase_uid=$1',[uid,change.kind,change.until,changedAt]);
        await db.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)',[admin.uid,'user_'+action,uid,JSON.stringify({reason,previous:activeModerationView(prior),kind:change.kind,until:change.until})]);
      } else if (action === 'grant') {
        const plan = data.plan;
        const days = Number(data.days);
        if (!['pro', 'mentor'].includes(plan) || !Number.isInteger(days) || days < 1 || days > MAX_GRANT_DAYS) { await db.query('ROLLBACK'); return send(response, 400, { error: `Choose Pro or Mentor and 1 to ${MAX_GRANT_DAYS} days.` }); }
        const { rows: [{ active_until }] } = plan === 'pro'
          ? await db.query(
            `INSERT INTO report_subscriptions(user_id, plan, valid_until) VALUES($1,'pro', $2::timestamptz + $3 * interval '1 day')
             ON CONFLICT (user_id) DO UPDATE SET valid_until = greatest(report_subscriptions.valid_until, $2::timestamptz) + $3 * interval '1 day'
             RETURNING valid_until AS active_until`, [uid, now(), days])
          : await db.query(
            // Activate now, but stack the gift on the latest existing end date. Keep the
            // original Pro record intact so ending a gift cannot take away prepaid Pro.
            `INSERT INTO mentor_entitlements(user_id, active, expires_at)
             SELECT $1, true, greatest($2::timestamptz,
               (SELECT valid_until FROM report_subscriptions WHERE user_id=$1),
               (SELECT expires_at FROM mentor_entitlements WHERE user_id=$1 AND active))
               + $3 * interval '1 day'
             ON CONFLICT (user_id) DO UPDATE SET active = true,
               expires_at = CASE WHEN mentor_entitlements.active AND mentor_entitlements.expires_at IS NULL
                 THEN NULL ELSE excluded.expires_at END
             RETURNING expires_at AS active_until`, [uid, now(), days]);
        if (active_until) await queuePlanCelebration(db, { userId: uid, plan, kind: 'grant', activeUntil: active_until });
        await db.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)', [admin.uid, 'user_grant', uid, JSON.stringify({ plan, days, reason, activeUntil: active_until })]);
      } else if (action === 'grant_voucher') {
        await db.query(`INSERT INTO reward_vouchers(user_id, badge_key, issued_at, expires_at) VALUES($1, $2, $3, $3::timestamptz + $4 * interval '1 day')`,
          [uid, 'admin-' + now().getTime(), now(), VOUCHER_CLAIM_DAYS]);
        await db.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)', [admin.uid, 'user_grant_voucher', uid, JSON.stringify({ reason, claim_days: VOUCHER_CLAIM_DAYS })]);
      } else if (action === 'revoke_voucher') {
        const gone = await db.query('DELETE FROM reward_vouchers WHERE id::text = $1 AND user_id = $2 AND claimed_at IS NULL', [clean(data.voucher, 40), uid]);
        if (!gone.rowCount) { await db.query('ROLLBACK'); return send(response, 409, { error: 'That voucher is already claimed or no longer exists.' }); }
        await db.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)', [admin.uid, 'user_revoke_voucher', uid, JSON.stringify({ reason, voucher: clean(data.voucher, 40) })]);
      } else {
        // A hard stop: the grace period is for late renewals, not for an operator ending access on purpose.
        const pro = action === 'end_mentor' ? { rowCount: 0 } : await db.query('DELETE FROM report_subscriptions WHERE user_id = $1', [uid]);
        const mentor = action === 'end_pro' ? { rowCount: 0 } : await db.query('UPDATE mentor_entitlements SET active = false, expires_at = $2 WHERE user_id = $1 AND active', [uid, now()]);
        await db.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)', [admin.uid, 'user_' + action, uid, JSON.stringify({ reason, pro_removed: pro.rowCount > 0, mentor_ended: mentor.rowCount > 0 })]);
      }
      await db.query('COMMIT');
    } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; } finally { db.release(); }
    const planName = (value) => value === 'mentor' ? 'Mentor' : 'Pro';
    if (isModeration) {
      const notices={
        block:['Your community access was restricted','You can still use your private journal. Contact support if you need help.'],
        suspend:['Your account was temporarily suspended','You can see when the suspension ends on the sign-in notice. Contact support if you need help.'],
        ban:['Your app access was banned','Contact support if you think this was a mistake. Your journal was not deleted.'],
        restore_access:['Your app access was restored','The previous app restriction was lifted.'],
      };
      const [title,message]=notices[action];
      await tell(uid,'security',title,message,'/support?topic=account#contact');
    } else if (action === 'grant') await tell(uid, 'billing', `A ${planName(data.plan)} plan was added to your account`, `A Ledgerline admin added ${Number(data.days)} days of ${planName(data.plan)}. It is active now.`, '/billing');
    else if (action === 'end_plan' || action === 'end_pro' || action === 'end_mentor') await tell(uid, 'billing', 'Your plan was ended', `A Ledgerline admin ended your ${action === 'end_mentor' ? 'Mentor plan' : action === 'end_pro' ? 'Pro plan' : 'plan'}. You can see what is active on the Billing page.`, '/billing');
    else if (action === 'grant_voucher') await tell(uid, 'rewards', 'A free Pro month voucher was added', 'A Ledgerline admin gave you a voucher for one month of Pro. Claim it from Rewards.', '/rewards');
    else if (action === 'revoke_voucher') await tell(uid, 'rewards', 'A voucher was removed', 'A Ledgerline admin removed an unclaimed voucher from your account.', '/rewards');
    send(response, 200, { saved: true });
  }

  async function handler(request, response) {
    const admin = await authenticate(request, response);
    if (!admin) return;
    try {
      if (!await reviewer(admin, auth)) return send(response, 403, { error: 'Admin access required.' });
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'GET') {
        const receipt = clean(url.searchParams.get('receipt'), 20);
        if (receipt) {
          const { rows: [row] } = await pool.query(`SELECT * FROM billing_invoices WHERE id::text = $1 AND transaction_id NOT LIKE 'manual-%'`, [receipt]);
          if (!row) return send(response, 404, { error: 'No receipt with that id.' });
          return send(response, 200, { pdf: (await invoicePdf(row)).toString('base64') });
        }
        const uid = clean(url.searchParams.get('uid'), 128);
        return uid ? await detail(uid, response) : await list(url, response);
      }
      const { error, data } = await readJson(request, 4096);
      if (error || !data || typeof data !== 'object') return send(response, typeof error === 'number' ? error : 400, { error: 'Enter a valid request.' });
      return await act(admin, data, response);
    } catch (error) {
      if (error?.status) return send(response, error.status, { error: error.message });
      console.error('Admin users request failed (' + (error?.code ?? 'unknown') + ').');
      send(response, 503, { error: 'The admin directory is unavailable right now.' });
    }
  }

  // The append-only log of everything done in the admin role. Newest first, filterable by the kind of action.
  async function audit(request, response) {
    const admin = await authenticate(request, response);
    if (!admin) return;
    try {
      if (!await reviewer(admin, auth)) return send(response, 403, { error: 'Admin access required.' });
      const url = new URL(request.url, 'http://localhost');
      const section = clean(url.searchParams.get('section'), 20);
      const kind = clean(url.searchParams.get('kind'), 30);
      const patterns = AUDIT_SECTIONS[section] ?? (kind ? [like(kind).replace(/^%/, '')] : null);
      const mine = url.searchParams.get('mine') === '1' ? admin.uid : null;
      const q = clean(url.searchParams.get('q'), 80);
      const days = Math.min(365, Math.max(0, Number.parseInt(url.searchParams.get('days'), 10) || 0));
      const page = Math.max(1, Math.min(10_000, Number.parseInt(url.searchParams.get('page'), 10) || 1));
      const filters = `($1::text[] IS NULL OR action LIKE ANY($1::text[])) AND ($2::text IS NULL OR target ILIKE $2)
         AND ($3::text IS NULL OR actor_id = $3) AND ($4::int = 0 OR created_at >= now() - make_interval(days => $4::int))`;
      const args = [patterns, q ? like(q) : null, mine, days];
      const { rows } = await pool.query(
        `SELECT id::text, actor_id, action, target, detail, created_at, count(*) OVER() AS total FROM admin_audit_log
         WHERE ${filters} ORDER BY id DESC LIMIT 50 OFFSET ${(page - 1) * 50}`, args);
      const { rows: all } = await pool.query(`SELECT action, count(*)::int AS n FROM admin_audit_log WHERE ($1::text IS NULL OR target ILIKE $1) AND ($2::text IS NULL OR actor_id = $2) AND ($3::int = 0 OR created_at >= now() - make_interval(days => $3::int)) GROUP BY action`, [args[1], mine, days]);
      const counts = Object.fromEntries(Object.entries(AUDIT_SECTIONS).map(([key, list]) => [key,
        all.filter((r) => list.some((pat) => pat.endsWith('%') ? r.action.startsWith(pat.slice(0, -1)) : r.action === pat)).reduce((sum, r) => sum + r.n, 0)]));
      counts.all = all.reduce((sum, r) => sum + r.n, 0);
      const total = rows[0] ? Number(rows[0].total) : 0;
      send(response, 200, { page, pages: Math.max(1, Math.ceil(total / 50)), total, counts, items: rows.map(({ total: _t, ...item }) => item) });
    } catch (error) {
      console.error('Admin audit request failed (' + (error?.code ?? 'unknown') + ').');
      send(response, 503, { error: 'The audit log is unavailable right now.' });
    }
  }

  return { handler, audit };
}
