/* Email and push for notifications. notify() calls deliver(); flushPending() runs on a timer for rows held back
   by quiet hours or the daily summary. Both channels are injected, so tests need no mail server or Firebase. */
import { createHash } from 'node:crypto';
import { KINDS, lockedKinds } from './notification-kinds.js';
import { DEFAULTS } from './notification-settings.js';
import { branded } from './email-layout.js';
import { inQuietHours } from './notification-schedule.js';

const channels = { sendEmail: null, sendPush: null };
export function configureDelivery(next) { Object.assign(channels, next); }

const origin = () => process.env.APP_ORIGIN ?? (process.env.APP_URL ? new URL(process.env.APP_URL).origin : 'https://ledgerline.app');
const link = (path) => new URL(path, origin()).href;
const fallback = { in_app: true, push: false, email: false };

export async function deliveryPlan(pool, userId, kind, inAppOnly) {
  const meta = KINDS[kind];
  const { rows: [row] } = await pool.query(
    `SELECT f.in_app,f.push,f.email AS email_enabled,s.email,s.quiet,s.delivery,
      coalesce(p.timezone,s.tz,'Asia/Kolkata') AS tz,
      EXISTS(SELECT 1 FROM push_tokens d WHERE d.user_id=a.firebase_uid) AS device
    FROM ledgerline_accounts a LEFT JOIN notification_prefs f ON f.user_id=a.firebase_uid AND f.kind=$2
    LEFT JOIN notification_settings s ON s.user_id=a.firebase_uid
    LEFT JOIN user_profile p ON p.user_id=a.firebase_uid WHERE a.firebase_uid=$1`, [userId, kind]);
  const defaults = DEFAULTS[kind] ?? fallback;
  const allow = channel => meta.locked || (row?.[channel === 'email' ? 'email_enabled' : channel] ?? defaults[channel]);
  return {
    visible: allow('in_app'),
    email: !inAppOnly && allow('email') && channels.sendEmail && row?.email || null,
    push: Boolean(!inAppOnly && allow('push') && channels.sendPush && row?.device),
    quiet: row?.quiet ?? '22-07',
    delivery: row?.delivery ?? 'instant',
    tz: row?.tz ?? 'Asia/Kolkata',
  };
}

const locked = lockedKinds();
const timed = new Set(['journal_reminder','streak_risk']);
// Keep a daily selection fixed until its next 8 pm cutoff. New events after 8 pm wait
// for the following summary, while a stopped/restarted worker can catch up later.
const quietFilter = `(s.quiet='off' OR
  (coalesce(s.quiet,'22-07')='22-07' AND v.local_now::time >= time '07:00' AND v.local_now::time < time '22:00')
  OR (s.quiet='23-06' AND v.local_now::time >= time '06:00' AND v.local_now::time < time '23:00'))`;
const dueFilter = `(n.kind=ANY($2::text[]) OR (
  ${quietFilter} AND (coalesce(s.delivery,'instant')='instant' OR n.kind IN ('journal_reminder','streak_risk')
    OR n.created_at < ((v.local_now::date + time '20:00'
      - CASE WHEN v.local_now::time < time '20:00' THEN interval '1 day' ELSE interval '0' END) AT TIME ZONE z.tz))))`;
const accountSettings = `LEFT JOIN notification_settings s ON s.user_id=n.user_id
  LEFT JOIN user_profile p ON p.user_id=n.user_id
  CROSS JOIN LATERAL (SELECT coalesce(p.timezone,s.tz,'Asia/Kolkata') AS tz) z
  CROSS JOIN LATERAL (SELECT $1::timestamptz AT TIME ZONE z.tz AS local_now) v`;
const sendable = `n.created_at > $1::timestamptz - interval '2 days' AND (n.email_pending OR n.push_pending)`;

/** Deliver rows only when eligible and with current toggles. Serialize retries per recipient;
    each channel clears independently so a push failure cannot repeat a successful email. */
export async function flushPending(pool, now = new Date(), onlyUser = null, onlyId = null) {
  if (!channels.sendEmail && !channels.sendPush) return;
  if (!onlyUser) await pool.query(`UPDATE notifications SET email_pending=false,push_pending=false
    WHERE id IN(SELECT id FROM notifications
    WHERE (email_pending OR push_pending) AND created_at <= $1::timestamptz-interval '2 days' LIMIT 1000)`, [now]);
  const { rows: people } = await pool.query(
    `SELECT n.user_id FROM notifications n ${accountSettings}
     WHERE ${sendable} AND ${dueFilter} AND ($3::text IS NULL OR n.user_id=$3) AND ($4::bigint IS NULL OR n.id=$4)
     GROUP BY n.user_id ORDER BY min(n.id) LIMIT 200`, [now, locked, onlyUser, onlyId]);
  for (const { user_id: userId } of people) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const { rows: [lock] } = await db.query(
        "SELECT pg_try_advisory_xact_lock(hashtextextended('notification-delivery:' || $1::text,0)) AS acquired", [userId]);
      if (!lock.acquired) { await db.query('ROLLBACK'); continue; }
      const { rows } = await db.query(
        `SELECT n.id::text,n.kind,n.title,n.body,n.target_url,n.email_pending,n.push_pending,
          f.email AS email_enabled,f.push AS push_enabled,s.email,
          EXISTS(SELECT 1 FROM push_tokens d WHERE d.user_id=n.user_id) AS device
         FROM notifications n ${accountSettings}
         LEFT JOIN notification_prefs f ON f.user_id=n.user_id AND f.kind=n.kind
         WHERE n.user_id=$3 AND ${sendable} AND ${dueFilter} AND ($4::bigint IS NULL OR n.id=$4)
         AND (n.kind <> ALL(ARRAY['journal_reminder','streak_risk']) OR n.created_at >= (v.local_now::date::timestamp AT TIME ZONE z.tz))
         ORDER BY n.id`, [now, locked, userId, onlyId]);
      // Old jobs must never say that a previous day's streak is at risk.
      await db.query(`UPDATE notifications n SET email_pending=false,push_pending=false
        FROM user_profile p WHERE n.user_id=$1 AND p.user_id=n.user_id AND n.kind=ANY($2::text[])
        AND (n.email_pending OR n.push_pending)
        AND (n.created_at AT TIME ZONE p.timezone)::date < ($3::timestamptz AT TIME ZONE p.timezone)::date`,
        [userId, ['journal_reminder','streak_risk'], now]);
      for (const channel of ['email','push']) {
        const sender = channel === 'email' ? channels.sendEmail : channels.sendPush;
        if (!sender) continue;
        const pending = rows.filter(r => r[channel + '_pending']);
        const chosen = pending.filter(r => (channel === 'email' ? r.email : r.device) &&
          (KINDS[r.kind]?.locked || (r[channel + '_enabled'] ?? DEFAULTS[r.kind]?.[channel])));
        if (chosen.length) {
          const presented = chosen.length > 50 ? [...chosen.slice(-49), { title: 'More Ledgerline updates', body: '', target_url: '/notifications' }] : chosen;
          try { await sender(channel === 'email' ? chosen[0].email : userId, presented, db); }
          catch { console.error('A notification channel could not be delivered.'); continue; }
        }
        if (pending.length) await db.query(`UPDATE notifications SET ${channel}_pending=false
          WHERE user_id=$1 AND id=ANY($2::bigint[])`, [userId, pending.map(r=>r.id)]);
      }
      await db.query('COMMIT');
    } catch {
      await db.query('ROLLBACK').catch(() => {});
      console.error('A notification could not be dispatched.');
    } finally { db.release(); }
  }
}

/** Start immediate delivery only for instant and safety messages; all daily/quiet rows stay queued. */
export function deliver(pool, userId, row, plan, now = new Date()) {
  if (!(plan.email || plan.push) || (!KINDS[row.kind]?.locked &&
      ((plan.delivery === 'daily' && !timed.has(row.kind)) || inQuietHours(plan.quiet, now, plan.tz)))) return Promise.resolve();
  return typeof pool.connect === 'function' ? flushPending(pool, now, userId, row.id) : Promise.resolve();
}

/** Real senders. `mail` is the app's mail config; `messaging` is firebase-admin's messaging. */
export function createSenders({ pool, mail, messaging }) {
  const sendEmail = !mail ? null : async (to, rows) => {
    const lines = rows.map((r) => `• ${r.title}${r.body ? '\n  ' + r.body : ''}\n  ${link(r.target_url)}`).join('\n\n');
    const branding = branded({
      title: rows.length === 1 ? rows[0].title : `${rows.length} updates from Ledgerline`,
      lines: rows.flatMap((r) => [r.body ? `${r.title}\n${r.body}` : r.title]),
      action: { label: rows.length === 1 ? 'Open it' : 'Open Ledgerline', href: link(rows.length === 1 ? rows[0].target_url : '/notifications') },
      origin: origin(), reason: 'You are getting this because you turned on email updates. Choose what reaches you in Settings.',
    });
    const message = {
      from: mail.from, to: { address: to },
      subject: rows.length === 1 ? rows[0].title : `${rows.length} updates from Ledgerline`,
      text: `${lines}\n\nChoose what reaches you: ${link('/notifications')}`, html: branding.html,
    };
    if (mail.provider === 'gmail') { await mail.transporter.sendMail(message); return; }
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + mail.apiKey, 'Content-Type': 'application/json',
        'Idempotency-Key': 'ledgerline-notification-' + createHash('sha256').update(JSON.stringify([to, rows.map(r => r.id ?? r.title)])).digest('hex') },
      body: JSON.stringify({ ...message, to: [to] }),
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('mail provider');
  };
  const sendPush = !messaging ? null : async (userId, rows, connection = pool) => {
    const { rows: tokens } = await connection.query('SELECT device_id,token FROM push_tokens WHERE user_id=$1', [userId]);
    if (!tokens.length) return;
    const items = rows.length > 3 ? [{ title: `${rows.length} new updates`, body: 'Open Ledgerline to see them.', target_url: '/notifications' }] : rows;
    for (const item of items) {
      const result = await messaging.sendEachForMulticast({
        tokens: tokens.map((t) => t.token),
        notification: { title: item.title, body: item.body ?? '' },
        webpush: { fcmOptions: { link: link(item.target_url) } },
      });
      // Remove tokens the push service says are dead.
      const dead = [];
      result.responses.forEach((r, i) => {
        if (!r.success && /registration-token-not-registered|invalid-registration-token/.test(r.error?.code ?? '')) dead.push(tokens[i].device_id);
      });
      if (dead.length) await connection.query('DELETE FROM push_tokens WHERE user_id=$1 AND device_id = ANY($2::text[])', [userId, dead]);
    }
  };
  return { sendEmail, sendPush };
}
