/* Where an account is signed in, and who may sign in next.
   Every browser sends a random device id (X-Device-Session). The server keeps a row per device: active, pending (waiting for
   approval), denied or revoked. Once an account has any device rows, requests must come from an active device. This lets a person
   end one device, or approve or deny a new one, without signing everyone out. Firebase's own sign-out of all devices stays available. */
import { readJson, send } from './http.js';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PENDING_MINUTES = 10, TOUCH_SECONDS = 300, CACHE_MS = 15_000, MAX_ROWS = 30;
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f<>]+/g, ' ').trim().slice(0, max);

/** "Chrome on Windows" from a user agent string. Coarse on purpose. */
export function describeDevice(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'an unknown system';
  return browser + ' on ' + os;
}
/** Only the first part of an address is kept, enough to recognise a network, not to identify a house. */
export function coarseIp(ip = '') {
  const v4 = String(ip).match(/^(\d{1,3})\.(\d{1,3})\./);
  if (v4) return v4[1] + '.' + v4[2] + '.x.x';
  const v6 = String(ip).split(':').filter(Boolean).slice(0, 3);
  return v6.length ? v6.join(':') + '::' : null;
}

export function createDeviceSessions(pool, { authenticate, notify = async () => null, twoStepEnabled = async () => false, now = () => Date.now() }) {
  const cache = new Map();
  const forget = (uid) => cache.delete(uid);

  async function snapshot(uid) {
    const hit = cache.get(uid);
    if (hit && hit.until > now()) return hit;
    await pool.query("UPDATE device_sessions SET status='denied', ended_at=now() WHERE user_id=$1 AND status='pending' AND created_at < now() - make_interval(mins => $2)", [uid, PENDING_MINUTES]);
    const { rows } = await pool.query('SELECT id::text, status, last_seen_at FROM device_sessions WHERE user_id=$1 ORDER BY last_seen_at DESC LIMIT 200', [uid]);
    const entry = { until: now() + CACHE_MS, count: rows.length, byId: new Map(rows.map((r) => [r.id, r])) };
    if (cache.size > 5000) cache.clear();
    cache.set(uid, entry);
    return entry;
  }

  /** Called by authenticateRequest for every ordinary request. Returns null when the request may go on, else a response to send. */
  async function check(claims, request) {
    const snap = await snapshot(claims.uid);
    if (!snap.count) return null;                       // never registered: older sign-ins keep working until the app registers them
    const id = String(request.headers['x-device-session'] ?? '').toLowerCase();
    const row = ID.test(id) ? snap.byId.get(id) : null;
    if (!row) return { status: 401, body: { error: 'Sign in again to continue.', sessionRequired: true } };
    if (row.status === 'revoked' || row.status === 'denied') return { status: 401, body: { error: 'This device was signed out.', sessionRevoked: true } };
    if (row.status === 'pending') return { status: 403, body: { error: 'Waiting for approval from one of your other devices.', approvalPending: true } };
    if (now() - new Date(row.last_seen_at).getTime() > TOUCH_SECONDS * 1000) {
      row.last_seen_at = new Date(now());
      pool.query('UPDATE device_sessions SET last_seen_at=now() WHERE id=$1', [id]).catch(() => {});
    }
    return null;
  }

  const view = (row, current) => ({ id: row.id, label: row.label, place: row.place, ip: row.ip_hint, status: row.status, current: row.id === current, createdAt: row.created_at, lastSeenAt: row.last_seen_at });

  async function handler(request, response) {
    const claims = await authenticate(request, response, { skipDevice: true });
    if (!claims) return;
    const uid = claims.uid;
    const current = String(request.headers['x-device-session'] ?? '').toLowerCase();
    try {
      const snap = await snapshot(uid);
      const me = snap.byId.get(current);
      const active = !snap.count || me?.status === 'active';
      if (request.method === 'GET' && new URL(request.url, 'http://localhost').searchParams.get('pending') === '1') {
        // Polled by signed-in devices so an approval request can pop up wherever the person is. Cheap: no query unless something is waiting.
        if (!active || ![...snap.byId.values()].some((r) => r.status === 'pending')) return send(response, 200, { pending: [] });
        const { rows } = await pool.query("SELECT * FROM device_sessions WHERE user_id=$1 AND status='pending' ORDER BY created_at DESC LIMIT 5", [uid]);
        return send(response, 200, { pending: rows.map((r) => view(r, current)) });
      }
      if (request.method === 'GET') {
        if (!active) return send(response, 200, { status: me?.status ?? 'unknown', devices: [] });   // a waiting device only learns its own status
        const [{ rows }, { rows: [settings] }] = await Promise.all([
          pool.query("SELECT * FROM device_sessions WHERE user_id=$1 AND status IN ('active','pending') ORDER BY last_seen_at DESC LIMIT 50", [uid]),
          pool.query('SELECT approve_new_devices FROM security_settings WHERE user_id=$1', [uid]),
        ]);
        return send(response, 200, { status: me?.status ?? 'unknown', devices: rows.map((r) => view(r, current)), approveNewDevices: settings?.approve_new_devices === true, twoStep: await twoStepEnabled(uid) });
      }
      const { error, data } = await readJson(request, 1024);
      if (error || !data || typeof data !== 'object') return send(response, typeof error === 'number' ? error : 400, { error: 'Enter a valid request.' });
      const target = String(data.id ?? '').toLowerCase();

      if (data.action === 'register') {
        if (!ID.test(target)) return send(response, 400, { error: 'Invalid device.' });
        const existing = snap.byId.get(target);
        if (existing) {
          if (['revoked', 'denied'].includes(existing.status)) return send(response, 200, { status: existing.status });
          return send(response, 200, { status: existing.status });
        }
        const ua = String(request.headers['user-agent'] ?? '');
        const place = [clean(request.headers['x-ledgerline-city'], 40), clean(request.headers['x-ledgerline-country'], 3)].filter(Boolean).join(', ') || null;
        const others = snap.count ? [...snap.byId.values()].filter((r) => r.status === 'active').length : 0;
        const wantsApproval = others > 0 && (await pool.query('SELECT approve_new_devices FROM security_settings WHERE user_id=$1', [uid])).rows[0]?.approve_new_devices === true && await twoStepEnabled(uid);
        const status = wantsApproval ? 'pending' : 'active';
        await pool.query(`INSERT INTO device_sessions(id,user_id,status,label,place,ip_hint) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
          [target, uid, status, describeDevice(ua), place, coarseIp(request.headers['x-ledgerline-client-ip'])]);
        await pool.query(`DELETE FROM device_sessions WHERE id IN (SELECT id FROM device_sessions WHERE user_id=$1 AND status IN ('revoked','denied') ORDER BY ended_at NULLS FIRST, last_seen_at LIMIT greatest(0,(SELECT count(*) FROM device_sessions WHERE user_id=$1)-$2))`, [uid, MAX_ROWS]).catch(() => {});
        forget(uid);
        if (others > 0) {
          await notify(uid, 'account', wantsApproval
            ? { title: 'Approve a new sign-in?', body: describeDevice(ua) + (place ? ' near ' + place : '') + ' is waiting. Approve or deny it under Settings, Devices.', target: '/settings#devices', dedupe: 'device:' + target }
            : { title: 'New sign-in to your account', body: describeDevice(ua) + (place ? ' near ' + place : '') + '. If this was not you, end it under Settings, Devices.', target: '/settings#devices', dedupe: 'device:' + target });
        }
        return send(response, 200, { status });
      }

      if (!active) return send(response, 403, { error: 'Approve this device from another signed-in device first.', approvalPending: true });

      if (data.action === 'revoke' || data.action === 'approve' || data.action === 'deny') {
        if (!ID.test(target)) return send(response, 400, { error: 'Invalid device.' });
        const from = data.action === 'revoke' ? "('active','pending')" : "('pending')";
        const to = { revoke: 'revoked', approve: 'active', deny: 'denied' }[data.action];
        const { rowCount } = await pool.query(`UPDATE device_sessions SET status=$3, ended_at=CASE WHEN $3='active' THEN NULL ELSE now() END WHERE id=$1 AND user_id=$2 AND status IN ${from}`, [target, uid, to]);
        forget(uid);
        return rowCount ? send(response, 200, { saved: true }) : send(response, 404, { error: 'That device is no longer listed.' });
      }
      if (data.action === 'revoke_others') {
        const { rowCount } = await pool.query("UPDATE device_sessions SET status='revoked', ended_at=now() WHERE user_id=$1 AND id<>$2 AND status IN ('active','pending')", [uid, current]);
        forget(uid);
        return send(response, 200, { saved: true, ended: rowCount });
      }
      if (data.action === 'setting') {
        const on = data.approveNewDevices === true;
        if (on && !(await twoStepEnabled(uid))) return send(response, 409, { error: 'Turn on two-step sign-in first. Approval works together with it.' });
        await pool.query(`INSERT INTO security_settings(user_id, approve_new_devices) VALUES($1,$2) ON CONFLICT (user_id) DO UPDATE SET approve_new_devices=$2, updated_at=now()`, [uid, on]);
        return send(response, 200, { saved: true });
      }
      return send(response, 400, { error: 'Choose a valid action.' });
    } catch (error) {
      console.error('Device sessions failed (' + (error?.code ?? error?.name ?? 'error') + ').');
      send(response, 503, { error: 'Devices are unavailable right now. Try again in a moment.' });
    }
  }
  return { handler, check, forget };
}
