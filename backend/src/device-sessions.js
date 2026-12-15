/* Tracks active browsers and enforces device sign-outs. */
import { readJson, send } from './http.js';
import { trustedProxyMetadata } from './guard.js';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOUCH_SECONDS = 300, CACHE_MS = 15_000, MAX_ROWS = 30;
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

export function createDeviceSessions(pool, { authenticate, notify = async () => null, now = () => Date.now() }) {
  const cache = new Map();
  const forget = (uid) => cache.delete(uid);

  async function snapshot(uid) {
    const hit = cache.get(uid);
    if (hit && hit.until > now()) return hit;
    // Release pending sessions created before device approval was retired.
    await pool.query("UPDATE device_sessions SET status='active' WHERE user_id=$1 AND status='pending'", [uid]);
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
        return send(response, 200, { pending: [] }); // Older tabs may still poll.
      }
      if (request.method === 'GET') {
        if (!active) return send(response, 200, { status: me?.status ?? 'unknown', devices: [] });   // a waiting device only learns its own status
        const { rows } = await pool.query("SELECT * FROM device_sessions WHERE user_id=$1 AND status='active' ORDER BY last_seen_at DESC LIMIT 50", [uid]);
        return send(response, 200, { status: me?.status ?? "unknown", devices: rows.map((r) => view(r, current)) });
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
        const proxy = trustedProxyMetadata(request);
        const place = [clean(proxy?.city, 40), clean(proxy?.country, 3)].filter(Boolean).join(', ') || null;
        const others = snap.count ? [...snap.byId.values()].filter((r) => r.status === 'active').length : 0;
        const status = 'active';
        await pool.query(`INSERT INTO device_sessions(id,user_id,status,label,place,ip_hint) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
          [target, uid, status, describeDevice(ua), place, coarseIp(proxy?.ip)]);
        await pool.query(`DELETE FROM device_sessions WHERE id IN (SELECT id FROM device_sessions WHERE user_id=$1 AND status IN ('revoked','denied') ORDER BY ended_at NULLS FIRST, last_seen_at LIMIT greatest(0,(SELECT count(*) FROM device_sessions WHERE user_id=$1)-$2))`, [uid, MAX_ROWS]).catch(() => {});
        forget(uid);
        if (others > 0) {
          await notify(uid, 'security', { title: 'New sign-in to your account', body: describeDevice(ua) + (place ? ' near ' + place : '') + '. If this was not you, end it under Settings, Devices.', target: '/settings#devices', dedupe: 'device:' + target });
        }
        return send(response, 200, { status });
      }

      if (!active) return send(response, 403, { error: 'Sign in again to manage devices.' });

      if (data.action === 'revoke') {
        if (!ID.test(target)) return send(response, 400, { error: 'Invalid device.' });
        const { rowCount } = await pool.query("UPDATE device_sessions SET status='revoked', ended_at=now() WHERE id=$1 AND user_id=$2 AND status='active'", [target, uid]);
        forget(uid);
        return rowCount ? send(response, 200, { saved: true }) : send(response, 404, { error: 'That device is no longer listed.' });
      }
      if (data.action === 'revoke_others') {
        const { rowCount } = await pool.query("UPDATE device_sessions SET status='revoked', ended_at=now() WHERE user_id=$1 AND id<>$2 AND status IN ('active','pending')", [uid, current]);
        forget(uid);
        return send(response, 200, { saved: true, ended: rowCount });
      }
      return send(response, 400, { error: 'Choose a valid action.' });
    } catch (error) {
      console.error('Device sessions failed (' + (error?.code ?? error?.name ?? 'error') + ').');
      send(response, 503, { error: 'Devices are unavailable right now. Try again in a moment.' });
    }
  }
  return { handler, check, forget };
}
