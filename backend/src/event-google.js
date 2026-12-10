/* Optional Google Calendar link for events. Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API; without them the feature stays off and hidden.
   Uses the calendar.events OAuth scope; LedgerLine does not read your calendar event list. The refresh token is encrypted
   and stays on the server. Every call is best effort: a calendar problem never blocks a registration. */
import { encryptField, decryptField } from './field-crypto.js';
import { hostCalendarEventId, meetError, requestGoogleMeet } from './event-meet.js';

export const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export function createEventCalendar(pool, { env = process.env, fetchImpl = fetch, origin = 'https://ledgerline.app' } = {}) {
  const clientId = env.GOOGLE_CLIENT_ID?.trim(), clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const enabled = Boolean(clientId && clientSecret);
  const form = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(8000) });

  async function accessToken(uid) {
    const { rows: [t] } = await pool.query('SELECT refresh_token_enc FROM event_google_tokens WHERE user_id=$1', [uid]);
    if (!t) return null;
    const r = await fetchImpl('https://oauth2.googleapis.com/token', form({ client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: decryptField(t.refresh_token_enc, env) }));
    if (!r.ok) {
      if (r.status === 400 || r.status === 401) await pool.query('DELETE FROM event_google_tokens WHERE user_id=$1', [uid]); // revoked on Google's side
      return null;
    }
    return (await r.json()).access_token;
  }
  const body = (e, where) => ({
    summary: e.title, description: (e.about ?? '').slice(0, 800) + '\n\n' + new URL('/e/' + e.slug, origin).href, location: where || undefined,
    start: { dateTime: new Date(e.starts_at).toISOString(), timeZone: e.tz }, end: { dateTime: new Date(e.ends_at).toISOString(), timeZone: e.tz },
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }] },
  });
  const whereFor = (e) => (e.format === 'online' ? e.meeting_url_private : [e.venue_private, e.city].filter(Boolean).join(', '));
  const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

  async function upsert(uid, e, existingId) {
    const token = await accessToken(uid);
    if (!token) return null;
    const r = await fetchImpl(existingId ? `${base}/${encodeURIComponent(existingId)}` : base, { method: existingId ? 'PUT' : 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body(e, whereFor(e))), signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    return (await r.json()).id;
  }

  async function remove(uid, googleEventId) {
    const token = await accessToken(uid);
    if (token) await fetchImpl(`${base}/${encodeURIComponent(googleEventId)}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8000) });
  }

  return {
    enabled, clientId,
    /** Exchanges the one-time code from Google Identity Services. Returns only { connected }. */
    async connect(q, uid, code) {
      if (typeof code !== 'string' || code.length < 10 || code.length > 2048) throw Object.assign(new Error('Google did not send a sign-in code.'), { status: 400 });
      const r = await fetchImpl('https://oauth2.googleapis.com/token', form({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: 'postmessage' }));
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.refresh_token || !String(data.scope ?? '').split(' ').includes(SCOPE)) throw Object.assign(new Error('Google Calendar was not connected. Allow adding events and try again.'), { status: 400 });
      await q(`INSERT INTO event_google_tokens (user_id, refresh_token_enc) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET refresh_token_enc=EXCLUDED.refresh_token_enc, connected_at=now()`, [uid, encryptField(data.refresh_token, env)]);
      return { connected: true };
    },
    async disconnect(q, uid) {
      const [t] = await q('DELETE FROM event_google_tokens WHERE user_id=$1 RETURNING refresh_token_enc', [uid]);
      if (t) await fetchImpl('https://oauth2.googleapis.com/revoke', form({ token: decryptField(t.refresh_token_enc, env) })).catch(() => {});
      return { connected: false };
    },
    async status(uid) { const { rows } = await pool.query('SELECT 1 FROM event_google_tokens WHERE user_id=$1', [uid]); return rows.length > 0; },
    async meet(uid, event) {
      if (!enabled) throw meetError(404, 'Google Calendar is not set up.');
      const token = await accessToken(uid);
      if (!token) throw Object.assign(meetError(409, 'Reconnect Google Calendar, then try again.'), { reconnectGoogle: true });
      try { return await requestGoogleMeet({ base, fetchImpl, token, event, origin }); }
      catch (error) {
        if (error.status) throw error;
        throw meetError(502, 'Could not reach Google Calendar. Try again, or enter a meeting link manually.');
      }
    },
    /** Add or update a guest's calendar event, and remember its id on the registration. */
    async sync(uid, e, reg) {
      if (!enabled) return false;
      const { rows: [current] } = await pool.query(`SELECT r.google_event_id FROM event_registrations r JOIN events e ON e.id=r.event_id
        WHERE r.id=$1 AND r.user_id=$2 AND r.status IN ('going','checked_in') AND e.status='live'`, [reg.id, uid]);
      if (!current) return false;
      const id = await upsert(uid, e, current.google_event_id);
      if (!id) return false;
      // Only update a still-active registration. Undo a new event created in Google
      // if the registration was cancelled while the request was in flight.
      const result = await pool.query(`UPDATE event_registrations SET google_event_id=$2 WHERE id=$1
        AND status IN ('going','checked_in') AND EXISTS (SELECT 1 FROM events e WHERE e.id=event_id AND e.status='live')`, [reg.id, id]);
      if (!result.rowCount && id !== current.google_event_id) await remove(uid, id);
      return result.rowCount > 0;
    },
    async syncHost(uid, e) {
      if (!enabled) return;
      const token = await accessToken(uid);
      if (!token) return;
      const id = hostCalendarEventId(e.id);
      const reservation = await pool.query(`UPDATE events SET host_google_event_id=$2
        WHERE id=$1 AND status='live' AND host_google_event_id IS NULL RETURNING id`, [e.id, id]);
      if (!reservation.rowCount) return; // Meet or another send already owns this host entry.
      const r = await fetchImpl(base + '?sendUpdates=none', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...body(e, whereFor(e)) }), signal: AbortSignal.timeout(8000) });
      if (r.ok && !(await pool.query(`SELECT 1 FROM events WHERE id=$1 AND status='live'`, [e.id])).rowCount) await remove(uid, id);
    },
    remove,
  };
}
