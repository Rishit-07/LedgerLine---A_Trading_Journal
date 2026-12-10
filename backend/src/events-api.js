/* HTTP for /api/events. One transaction per request; mail, push and calendar work run after COMMIT and never fail the request. */
import { readJson, send } from './http.js';
import { createRateLimiter } from './guard.js';
import { eventsStore } from './events.js';
import { CITIES } from './event-cities.js';
import { isToken } from './events-core.js';

export function createEventsApi(pool, authenticate, deps = {}) {
  const limits = {
    scan: createRateLimiter({ windowMs: 60_000, max: 90 }),
    ticketStatus: createRateLimiter({ windowMs: 60_000, max: 90 }),
    lookup: createRateLimiter({ windowMs: 60_000, max: 60 }),
    create: createRateLimiter({ windowMs: 3_600_000, max: 12 }),
    register: createRateLimiter({ windowMs: 60_000, max: 20 }),
    message: createRateLimiter({ windowMs: 60_000, max: 6 }),
  };
  const throttle = (name, uid) => { if (!limits[name](uid).allowed) throw Object.assign(new Error('Too many tries. Wait a minute and try again.'), { status: 429 }); };

  return async function handle(request, response) {
    const claims = await authenticate(request, response);
    if (!claims) return;
    const uid = claims.uid;
    const params = new URL(request.url, 'http://localhost').searchParams;
    let db;
    try {
      let body = {};
      if (request.method === 'POST') {
        const { error, data } = await readJson(request, 32_768);
        if (error || !data || typeof data !== 'object' || Array.isArray(data)) return send(response, error ?? 400, { error: 'Check the details and try again.' });
        body = data;
      }
      if (request.method === 'GET' && params.get('config') === '1') {
        return send(response, 200, { cities: CITIES.map(({ key, name, country }) => ({ key, name, country })), googleCalendar: Boolean(deps.calendar?.enabled), googleClientId: deps.calendar?.enabled ? deps.calendar.clientId : null });
      }
      db = await pool.connect();
      await db.query('BEGIN');
      const q = async (sql, values) => (await db.query(sql, values)).rows;
      const store = eventsStore(q, { identify: deps.identify, lookupUid: deps.lookupUid, origin: deps.origin, env: deps.env });
      const slug = params.get('slug') ?? body.slug;
      let out;
      if (request.method === 'GET') {
        if (params.get('scope') === 'discover') out = await store.discover(uid);
        else if (params.get('scope') === 'mine') out = await store.mine(uid);
        else if (params.get('scope') === 'clubs') out = await store.ownedClubs(uid);
        else if (slug && params.get('myTicketStatus') === '1') { throttle('ticketStatus', uid); out = await store.myTicketStatus(uid, slug); }
        else if (slug && params.get('manage') === '1') out = await store.manage(uid, slug, { query: params.get('q') ?? '' });
        else if (slug && params.get('ics') === '1') out = await store.ics(uid, slug);
        else if (slug && params.get('ticket')) { throttle('lookup', uid); const t = params.get('ticket'); out = isToken(t) ? await store.scan(uid, slug, { token: t, peek: true }) : { result: 'not_on_list' }; }
        else if (slug) out = await store.view(uid, slug);
        else throw Object.assign(new Error('Not found.'), { status: 404 });
      } else {
        switch (body.action) {
          case 'create': throttle('create', uid); out = await store.create(uid, body); break;
          case 'update': out = await store.update(uid, slug, body); break;
          case 'cancelEvent': out = await store.cancelEvent(uid, slug); break;
          case 'register': throttle('register', uid); out = await store.register(uid, slug, body.answers); break;
          case 'confirmOffer': out = await store.confirmOffer(uid, slug); break;
          case 'cancel': out = await store.cancelMine(uid, slug); break;
          case 'decide': out = await store.decide(uid, slug, body.registrationId, body.approve === true); break;
          case 'scan': throttle('scan', uid); out = await store.scan(uid, slug, { token: body.token, code: body.code }); break;
          case 'checkin': throttle('scan', uid); out = await store.checkin(uid, slug, body.registrationId, body.undo === true); break;
          case 'form': out = await store.saveForm(uid, slug, body.fields); break;
          case 'setRole': out = await store.setRole(uid, slug, body); break;
          case 'removeRole': out = await store.removeRole(uid, slug, body.userId); break;
          case 'switches': out = await store.setSwitches(uid, slug, body); break;
          case 'message': throttle('message', uid); out = await store.message(uid, slug, body); break;
          case 'googleConnect': if (!deps.calendar?.enabled) throw Object.assign(new Error('Google Calendar is not set up.'), { status: 404 }); out = await deps.calendar.connect(q, uid, body.code); break;
          case 'syncCalendar': out = await store.syncMine(uid, slug); break;
          case 'googleDisconnect': if (!deps.calendar?.enabled) throw Object.assign(new Error('Google Calendar is not set up.'), { status: 404 }); out = await deps.calendar.disconnect(q, uid); break;
          default: throw Object.assign(new Error('Unknown action.'), { status: 400 });
        }
      }
      await db.query('COMMIT');
      if (out?.status === 'expired') return send(response, 409, { error: out.message });
      send(response, 200, out);
      for (const effect of store.effects) effect({ notify: deps.notify, mailEvent: deps.mailEvent, calendar: deps.calendar }).catch(() => {});
    } catch (error) {
      if (db) await db.query('ROLLBACK').catch(() => {});
      send(response, error.status ?? 503, { error: error.status ? error.message : 'Events are unavailable right now.', problems: error.problems });
    } finally { db?.release(); }
  };
}
