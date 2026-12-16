/* Notifications: one notify() applies the person's switches, stores the inbox row and tells open pages.
   The API lists, marks read, deletes, mutes a category and streams new rows to open tabs. */
import { EventEmitter } from 'node:events';
import { readJson, send } from './http.js';
import { KINDS, lockedKinds, switchableKinds } from './notification-kinds.js';
import { deliver, deliveryPlan } from './notification-delivery.js';
import {moderationAccount,moderationDenial} from './account-moderation.js';
import { DEFAULTS } from './notification-settings.js';

export const bus = new EventEmitter();
bus.setMaxListeners(0);
const KEEP_DAYS = 90;
const PAGE = 30;

// Trading results and tips never go in a notification. Plan prices are fine because billing is not trading.
const MONEY = /(?:[$€£₹]|\b(?:rs\.?|inr|usd)\b)\s?\d|\d[\d,.]*\s?(?:rupees|dollars|usd|inr)\b/i;
const PNL = /\b(?:profit|p&l|pnl|you (?:made|lost|won)|buy|sell|target price|stop price)\b/i;
export function allowedText(kind, ...parts) {
  const text = parts.join(' ');
  if (KINDS[kind]?.category === 4 && /billing|account|security/.test(kind)) return !PNL.test(text);
  return !MONEY.test(text) && !PNL.test(text);
}

const clip = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const safeTarget = (value) => typeof value === 'string' && /^\/(?!\/)[\w\-./?=&#%]*$/.test(value) && value.length <= 200 ? value : '/dashboard';

/** Create a notification. `dedupe` makes a repeat of the same event a no-op. Returns the row, or null if skipped. */
const ACTOR_SQL = `SELECT user_id AS id, coalesce(nullif(display_name,''),'A Ledgerline member') AS name, encode(profile_picture,'base64') AS avatar FROM user_profile WHERE user_id = ANY($1::text[])`;
/** Name and photo of the people some notifications are about, as { id: { name, avatar } }. */
export async function actorsOf(pool, ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return {};
  const { rows } = await pool.query(ACTOR_SQL, [list]);
  return Object.fromEntries(rows.map((r) => [r.id, { name: r.name, avatar: r.avatar }]));
}

export async function notify(pool, userId, kind, { title, body = '', target = '/dashboard', dedupe = null, actor = null, inAppOnly = false, createdAt = new Date(), rewardUnlocked = null, eventId = null }) {
  const meta = KINDS[kind];
  if (!meta) throw new Error('Unknown notification kind.');
  const cleanTitle = clip(title, 140);
  const cleanBody = clip(body, 300);
  if (!cleanTitle || !allowedText(kind, cleanTitle, cleanBody)) return null;
  const plan = await deliveryPlan(pool, userId, kind, inAppOnly);
  if (!plan.visible && !plan.email && !plan.push) return null;
  // For event notifications, take a key share lock during insertion. If a host has
  // already deleted the event there is no row to lock, so delayed reminders do not
  // resurrect the deleted event in the inbox. If we win, deletion cleans up the row.
  const fields = '$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12';
  const insert = eventId ? `SELECT ${fields} FROM (SELECT id FROM events WHERE id=$13 FOR KEY SHARE) live_event WHERE true` : `VALUES(${fields})`;
  const { rows: [row] } = await pool.query(
    `INSERT INTO notifications(user_id,kind,category,title,body,target_url,dedupe_key,actor_id,in_app_visible,email_pending,push_pending,created_at)
     ${insert} ON CONFLICT (user_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
     RETURNING id::text,kind,category,title,body,target_url,created_at,read_at,actor_id`,
    [userId, kind, meta.category, cleanTitle, cleanBody, safeTarget(target), dedupe ? clip(dedupe, 120) : null, actor ? clip(actor, 128) : null, plan.visible, Boolean(plan.email), plan.push, createdAt, ...(eventId ? [eventId] : [])]);
  if (!row) return null;
  if (plan.visible) {
    const actorData = row.actor_id ? { actor: (await actorsOf(pool, [row.actor_id]).catch(() => ({})))[row.actor_id] ?? null } : {};
    // This hint is for a live, newly issued voucher, never the inbox history or a reminder.
    const hint = kind === 'rewards' && rewardUnlocked ? { rewardUnlocked } : {};
    const [item] = await addSourceNames(pool, userId, [row]).catch(() => [row]);
    bus.emit(userId, { ...item, ...actorData, ...hint });
  }
  await deliver(pool, userId, row, plan, createdAt).catch(() => {});
  return row;
}

// Only describe sources that the authenticated recipient can still see.
export const EVENT_NOTICE_KINDS = ['event_updates','event_reminders','event_messages','event_hosting'];
const SOURCE_SQL = `SELECT n.id::text,
  CASE WHEN e.id IS NOT NULL THEN e.title ELSE c.name END AS source_name
  FROM notifications n
  LEFT JOIN events e ON n.kind=ANY($3::text[]) AND n.target_url='/e/' || e.slug
    AND (e.visibility<>'club'
      OR EXISTS (SELECT 1 FROM event_roles r WHERE r.event_id=e.id AND r.user_id=$1)
      OR EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id=e.id AND r.user_id=$1)
      OR EXISTS (SELECT 1 FROM club_members m WHERE m.club_id=e.host_club_id AND m.user_id=$1))
  LEFT JOIN clubs c ON c.id=substring(n.target_url FROM '^/clubs/([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})(?:[/?#]|$)')::uuid
    AND (c.visibility='public' OR c.owner_id=$1 OR EXISTS (SELECT 1 FROM club_members m WHERE m.club_id=c.id AND m.user_id=$1))
  WHERE n.user_id=$1 AND n.id=ANY($2::bigint[])`;
async function addSourceNames(pool, uid, items) {
  const ids = items.filter(item => EVENT_NOTICE_KINDS.includes(item.kind)
    || /^\/clubs\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:[/?#]|$)/i.test(item.target_url)).map(item => item.id);
  if (!ids.length) return items;
  const { rows } = await pool.query(SOURCE_SQL, [uid, ids, EVENT_NOTICE_KINDS]);
  const names = new Map(rows.filter(row => row.source_name).map(row => [row.id, row.source_name]));
  return items.map(item => names.has(item.id) ? { ...item, source_name: names.get(item.id) } : item);
}

const visible = `n.in_app_visible AND n.created_at > now() - interval '${KEEP_DAYS} days' AND (
  n.kind = ANY($2::text[]) OR NOT EXISTS (SELECT 1 FROM notification_prefs p WHERE p.user_id=n.user_id AND p.kind=n.kind AND p.in_app=false))`;

export function createNotificationApi(pool, authenticate) {
  const unreadCount = async (uid) => (await pool.query(
    `SELECT count(*)::int AS n FROM notifications n WHERE n.user_id=$1 AND n.read_at IS NULL AND ${visible}`, [uid, lockedKinds()])).rows[0].n;

  const list = async (request, response, claims) => {
    const url = new URL(request.url, 'http://localhost');
    const filter = url.searchParams.get('filter') ?? 'all';
    const event = url.searchParams.get('event');
    if (event !== null && !/^[a-z0-9-]{1,160}$/.test(event)) return send(response, 400, { error: 'Invalid event.' });
    const before = /^\d{1,15}$/.test(url.searchParams.get('before') ?? '') ? url.searchParams.get('before') : null;
    const category = /^[0-4]$/.test(filter) ? Number(filter) : null;
    const { rows } = await pool.query(
      `SELECT n.id::text,n.kind,n.category,n.title,n.body,n.target_url,n.created_at,n.read_at,n.actor_id
       FROM notifications n WHERE n.user_id=$1 AND ${visible}
       AND ($3::bigint IS NULL OR n.id < $3) AND ($4::smallint IS NULL OR n.category=$4) AND ($5::boolean IS NOT TRUE OR n.read_at IS NULL)
       AND ($6::text IS NULL OR (n.target_url=$6 AND n.kind=ANY($7::text[])))
       ORDER BY n.id DESC LIMIT ${PAGE + 1}`,
      [claims.uid, lockedKinds(), before, category, filter === 'unread', event === null ? null : '/e/' + event, EVENT_NOTICE_KINDS]);
    const more = rows.length > PAGE;
    const items = rows.slice(0, PAGE);
    const next = more ? items.at(-1).id : null;
    // Event details only need the recipient's updates, not global badges or actor photos.
    if (event !== null) return send(response, 200, { items, next });
    const [namedItems, actors, unread] = await Promise.all([
      addSourceNames(pool, claims.uid, items).catch(() => items), actorsOf(pool, items.map((i) => i.actor_id)), unreadCount(claims.uid),
    ]);
    send(response, 200, { items: namedItems, actors, next, unread });
  };

  const main = async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    if (request.method === 'GET') return list(request, response, claims);
    const { error, data } = await readJson(request, 1024);
    if (error || !data) return send(response, error ?? 400, { error: 'Enter a valid request.' });
    const id = /^\d{1,15}$/.test(String(data.id ?? '')) ? String(data.id) : null;
    if (data.action === 'read' || data.action === 'unread') {
      if (!id) return send(response, 400, { error: 'Unknown notification.' });
      const { rowCount } = await pool.query('UPDATE notifications SET read_at = CASE WHEN $3 THEN now() END WHERE id=$1 AND user_id=$2 AND in_app_visible', [id, claims.uid, data.action === 'read']);
      if (!rowCount) return send(response, 404, { error: 'Unknown notification.' });
    } else if (data.action === 'delete') {
      if (!id) return send(response, 400, { error: 'Unknown notification.' });
      const { rowCount } = await pool.query('DELETE FROM notifications WHERE id=$1 AND user_id=$2 AND in_app_visible', [id, claims.uid]);
      if (!rowCount) return send(response, 404, { error: 'Unknown notification.' });
    } else if (data.action === 'clear_read') {
      await pool.query('DELETE FROM notifications WHERE user_id=$1 AND in_app_visible AND read_at IS NOT NULL', [claims.uid]);
    } else if (data.action === 'read_all') {
      await pool.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND in_app_visible AND read_at IS NULL', [claims.uid]);
    } else if (data.action === 'mute') {
      const category = Number(data.category);
      const kinds = Number.isInteger(category) ? switchableKinds(category) : [];
      if (!kinds.length) return send(response, 400, { error: 'This kind cannot be muted.' });
      for (const kind of kinds) {
        const start = DEFAULTS[kind] ?? { push: false, email: false };
        await pool.query(
          `INSERT INTO notification_prefs(user_id,kind,in_app,push,email) VALUES($1,$2,false,$3,$4)
           ON CONFLICT (user_id,kind) DO UPDATE SET in_app=false, updated_at=now()`, [claims.uid, kind, start.push, start.email]);
      }
    } else {
      return send(response, 400, { error: 'Unknown action.' });
    }
    send(response, 200, { saved: true, unread: await unreadCount(claims.uid) });
  };

  const count = async (request, response) => {
    const claims = await authenticate(request, response);
    if (claims) send(response, 200, { unread: await unreadCount(claims.uid) });
  };

  /* Server-sent events: one open request per tab. Sends each new row as it is created. */
  const open = new Map();   // live streams per user, so one account cannot hold thousands of connections
  const stream = async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    if ((open.get(claims.uid) ?? 0) >= 5) return send(response, 429, { error: 'Too many open tabs. Close one and try again.' });
    open.set(claims.uid, (open.get(claims.uid) ?? 0) + 1);
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive',
      'X-Content-Type-Options': 'nosniff', 'X-Accel-Buffering': 'no', 'Content-Security-Policy': "default-src 'none'",
    });
    response.write('retry: 5000\n\n');
    const push = (row) => {
      // A stream opened before a lockout must not leak its next inbox item.
      void moderationAccount(pool,claims.uid).then(current=>{
        if(response.writableEnded||response.destroyed)return;
        if(!current||moderationDenial(current,'GET','/api/notifications/stream')){response.end();return;}
        response.write('event: notification\ndata: ' + JSON.stringify({ ...row, unread: undefined }) + '\n\n');
      }).catch(()=>response.end());
    };
    bus.on(claims.uid, push);
    const beat = setInterval(() => response.write(': keep-alive\n\n'), 25_000);
    // Tokens last an hour; end the stream before then so the page reconnects with a fresh one.
    const limit = setTimeout(() => response.end(), 10 * 60_000);
    request.on('close', () => { open.set(claims.uid, Math.max(0, (open.get(claims.uid) ?? 1) - 1)); bus.off(claims.uid, push); clearInterval(beat); clearTimeout(limit); });
  };
  return { main, count, stream };
}
