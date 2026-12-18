/* HTTP for /api/events. One transaction per request; mail, push and calendar work run after COMMIT and never fail the request. */
import { readJson, send } from './http.js';
import { createRateLimiter } from './guard.js';
import { eventsStore } from './events.js';
import { CITIES } from './event-cities.js';
import { eventCoverJsonLimit, prepareEventCover } from './event-cover.js';
import { eventGeocoder } from './event-geocoder.js';
import { eventRouter } from './event-router.js';
import { eligibleReviewer } from './mentor-verification.js';
import { eventReportQueue, reviewEventReport } from './event-moderation.js';
import { isToken, icsFeed } from './events-core.js';

export function createEventsApi(pool, authenticate, deps = {}) {
  const search = deps.geocoder ?? eventGeocoder({ env: deps.env });
  const router = deps.router ?? eventRouter({ env: deps.env });
  const limits = {
    geocode: createRateLimiter({ windowMs: 60_000, max: 12 }),
    route: createRateLimiter({ windowMs: 60_000, max: 10 }),
    times: createRateLimiter({ windowMs: 60_000, max: 6 }),
    coverWrite: createRateLimiter({ windowMs: 60_000, max: 5 }),
    coverRead: createRateLimiter({ windowMs: 60_000, max: 180 }),
    scan: createRateLimiter({ windowMs: 60_000, max: 90 }),
    ticketStatus: createRateLimiter({ windowMs: 60_000, max: 90 }),
    lookup: createRateLimiter({ windowMs: 60_000, max: 60 }),
    create: createRateLimiter({ windowMs: 3_600_000, max: 12 }),
    register: createRateLimiter({ windowMs: 60_000, max: 20 }),
    googleMeet: createRateLimiter({ windowMs: 60_000, max: 18 }),
    report: createRateLimiter({ windowMs: 60_000, max: 6 }),
    message: createRateLimiter({ windowMs: 60_000, max: 6 }),
  };
  const throttle = (name, uid) => { if (!limits[name](uid).allowed) throw Object.assign(new Error('Too many tries. Wait a minute and try again.'), { status: 429 }); };

  return async function handle(request, response) {
    const claims = await authenticate(request, response);
    if (!claims) return;
    const uid = claims.uid;
    const params = new URL(request.url, 'http://localhost').searchParams;
    const moderating = params.get('scope') === 'moderation';
    if (moderating && !eligibleReviewer(claims)) return send(response, 403, { error: 'Reviewers only.' });
    let db;
    try {
      let body = {}, image;
      if (request.method === 'POST') {
        const upload = params.get('coverUpload') === '1';
        if (upload) throttle('coverWrite', uid);
        const { error, data } = await readJson(request, upload ? eventCoverJsonLimit : 32_768);
        if (error || !data || typeof data !== 'object' || Array.isArray(data)) {
          if (upload && error === 413) return send(response, 413, { error: 'Cover image is too large.', problems: { coverImage: 'Choose an image up to 2 MB.' } });
          return send(response, error ?? 400, { error: 'Check the details and try again.' });
        }
        body = data;
        if (!moderating && (body.action === 'findVenue' || body.action === 'lookupVenue')) {
          throttle('geocode', uid);
          return send(response, 200, await search.find(body));
        }
        if (body.action === 'create') throttle('create', uid);
        if (!moderating && body.coverImage !== undefined) {
          if (!['create', 'update'].includes(body.action) || (body.coverImage !== null && !upload)) return send(response, 400, { error: 'Invalid cover image upload.' });
          if (body.coverImage !== null) {
            // Check update permission before processing or sending the image for screening.
            // The transaction checks it again under the event lock before writing.
            if (body.action === 'update') {
              const found = await pool.query(`SELECT 1 FROM events e JOIN event_roles r ON r.event_id=e.id
                WHERE e.slug=$1 AND e.status='live' AND r.user_id=$2 AND r.role IN ('host','co_host')`, [params.get('slug') ?? body.slug, uid]);
              if (!found.rowCount) return send(response, 404, { error: 'This event was not found.' });
            }
            image = await (deps.prepareCover ?? prepareEventCover)(body.coverImage, uid);
          } else image = null;
        }
      }
      if (request.method === 'GET' && params.get('config') === '1') {
        return send(response, 200, { cities: CITIES, venueSearch: search.enabled, routing: router.enabled, liveTraffic: Boolean(router.live), googleCalendar: Boolean(deps.calendar?.enabled), googleClientId: deps.calendar?.enabled ? deps.calendar.clientId : null });
      }
      db = await pool.connect();
      await db.query('BEGIN');
      const q = async (sql, values) => (await db.query(sql, values)).rows;
      if (moderating) {
        const result = request.method === 'GET' ? await eventReportQueue(q, params) : await reviewEventReport(q, uid, body);
        await db.query('COMMIT');
        return send(response, 200, result);
      }
      const store = eventsStore(q, { identify: deps.identify, lookupUid: deps.lookupUid, origin: deps.origin, env: deps.env });
      const slug = params.get('slug') ?? body.slug;
      let out, calendarTarget, meetTarget, routeTarget;
      if (request.method === 'GET') {
        if (params.get('scope') === 'discover') out = await store.discover(uid);
        else if (params.get('scope') === 'mine') out = await store.mine(uid);
        else if (params.get('scope') === 'clubs') out = await store.ownedClubs(uid);
        else if (params.get('scope') === 'club') out = await store.clubEvents(uid, params.get('clubId'));
        else if (slug && params.has('coverImage')) { throttle('coverRead', uid); out = await store.coverImage(uid, slug, params.get('coverImage'), params.get('v')); }
        else if (slug && params.get('myTicketStatus') === '1') { throttle('ticketStatus', uid); out = await store.myTicketStatus(uid, slug); }
        else if (slug && params.get('manage') === '1') out = await store.manage(uid, slug, { query: params.get('q') ?? '', page: params.get('page'), filter: params.get('filter') ?? '', guestsOnly: params.get('panel') === 'guests' });
        else if (slug && params.get('ics') === '1') out = await store.ics(uid, slug);
        else if (slug && params.get('export') === 'guests') out = await store.exportGuests(uid, slug);
        else if (slug && params.get('ticket')) { throttle('lookup', uid); const t = params.get('ticket'); out = isToken(t) ? await store.scan(uid, slug, { token: t, peek: true }) : { result: 'not_on_list' }; }
        else if (slug) out = await store.view(uid, slug);
        else throw Object.assign(new Error('Not found.'), { status: 404 });
      } else {
        switch (body.action) {
          case 'create': out = await store.create(uid, body, image); break;
          case 'update': out = await store.update(uid, slug, body, image); break;
          case 'cancelEvent': out = await store.cancelEvent(uid, slug); break;
          case 'deleteEvent': {
            if (request.method !== 'POST' || body.confirm !== true) throw Object.assign(new Error('Confirm that you want to permanently delete this event.'), { status: 400 });
            out = await store.deleteEvent(uid, slug); break;
          }
          case 'reportEvent': throttle('report', uid); out = await store.report(uid, slug, body); break;
          case 'register': throttle('register', uid); out = await store.register(uid, slug, body.answers); break;
          case 'confirmOffer': out = await store.confirmOffer(uid, slug); break;
          case 'cancel': out = await store.cancelMine(uid, slug); break;
          case 'removeGuest':
            if (body.confirm !== true) throw Object.assign(new Error('Confirm that you want to remove this guest.'), { status: 400 });
            throttle('register', uid); out = await store.removeGuest(uid, slug, body.registrationId, body.checkedInAt, body.registrationUpdatedAt); break;
          case 'decide': out = await store.decide(uid, slug, body.registrationId, body.approve === true, body.requestAt); break;
          case 'scan': throttle('scan', uid); out = await store.scan(uid, slug, { token: body.token, code: body.code }); break;
          case 'checkin': throttle('scan', uid); out = await store.checkin(uid, slug, body.registrationId, body.undo === true); break;
          case 'form': out = await store.saveForm(uid, slug, body.fields); break;
          case 'setRole': out = await store.setRole(uid, slug, body); break;
          case 'removeRole': out = await store.removeRole(uid, slug, body.userId); break;
          case 'switches': out = await store.setSwitches(uid, slug, body); break;
          case 'save': out = await store.setSaved(uid, slug, body.on === true); break;
          case 'follow': out = await store.setFollow(uid, slug, body.target, body.on === true); break;
          case 'feedback': throttle('message', uid); out = await store.feedback(uid, slug, body); break;
          case 'recap': throttle('message', uid); out = await store.postRecap(uid, slug, body.text); break;
          case 'message': throttle('message', uid); out = await store.message(uid, slug, body); break;
          case 'googleConnect': if (!deps.calendar?.enabled) throw Object.assign(new Error('Google Calendar is not set up.'), { status: 404 }); out = await deps.calendar.connect(q, uid, body.code); break;
          case 'route': {
            throttle('route', uid);
            routeTarget = { kind: 'route', ...(await store.routePlan(uid, slug)) };
            break;
          }
          case 'parking': {
            throttle('route', uid);
            routeTarget = { kind: 'parking', pin: await store.routeTarget(uid, slug) };
            break;
          }
          case 'times': {
            throttle('times', uid);
            routeTarget = { kind: 'times', targets: await store.routeTargets(uid, body.slugs) };
            break;
          }
          case 'setMeetingLink': out = await store.setMeetingLink(uid, slug, body); break;
          case 'createGoogleMeet':
            if (!deps.calendar?.enabled || !deps.calendar.meet) throw Object.assign(new Error('Google Calendar is not set up.'), { status: 404 });
            if (body.confirm !== true) throw Object.assign(new Error('Review the event details before creating a Google Meet.'), { status: 400 });
            throttle('googleMeet', uid);
            meetTarget = await store.prepareGoogleMeet(uid, slug, body.expected);
            break;
          case 'syncCalendar':
            if (!deps.calendar?.enabled) throw Object.assign(new Error('Google Calendar is not set up.'), { status: 404 });
            calendarTarget = await store.syncMine(uid, slug); break;
          case 'googleDisconnect': if (!deps.calendar?.enabled) throw Object.assign(new Error('Google Calendar is not set up.'), { status: 404 }); out = await deps.calendar.disconnect(q, uid); break;
          default: throw Object.assign(new Error('Unknown action.'), { status: 400 });
        }
      }
      await db.query('COMMIT');
      if (routeTarget) {
        db.release(); db = null; // The routing request must never hold a database connection.
        if (routeTarget.kind === 'parking') return send(response, 200, await router.parking(routeTarget.pin));
        if (routeTarget.kind === 'times') return send(response, 200, await router.times({ from: body.from, targets: routeTarget.targets, mode: body.mode }));
        return send(response, 200, await router.route({ from: body.from, to: routeTarget.pin, mode: body.mode, arriveBy: routeTarget.startsAt }));
      }
      if (meetTarget) {
        db.release(); db = null; // Google network requests must never hold an open database transaction.
        const result = await deps.calendar.meet(uid, meetTarget);
        db = await pool.connect();
        await db.query('BEGIN');
        const saved = await store.finishGoogleMeet(uid, meetTarget, result);
        await db.query('COMMIT');
        if (saved.orphaned) {
          db.release(); db = null;
          if (result.created) await deps.calendar.remove(uid, meetTarget.host_google_event_id).catch(() => {});
          return send(response, 409, { error: 'This event is no longer active.' });
        }
        return send(response, 200, saved);
      }
      if (out?.googleMeet && (!deps.calendar?.enabled || !deps.calendar.meet)) out.googleMeet.available = false;
      if (calendarTarget) {
        db.release(); db = null; // Calendar calls back into the pool. Never hold a transaction or connection while waiting.
        try {
          const synced = await deps.calendar.sync(uid, calendarTarget.event, calendarTarget.registration);
          if (!synced) return send(response, 502, { error: 'Google Calendar did not confirm the event. Try again or download the calendar file.' });
        } catch {
          return send(response, 502, { error: 'Google Calendar did not confirm the event. Try again or download the calendar file.' });
        }
        return send(response, 200, { synced: true });
      }
      if (out?.status === 'expired') return send(response, 409, { error: out.message });
      send(response, 200, out);
      for (const effect of store.effects) effect({ notify: deps.notify, mailEvent: deps.mailEvent, calendar: deps.calendar }).catch(() => {});
    } catch (error) {
      if (db) await db.query('ROLLBACK').catch(() => {});
      send(response, error.status ?? 503, { error: error.status ? error.message : 'Events are unavailable right now.', problems: error.problems, ...(error.retryAt ? { retryAt: error.retryAt } : {}), ...(error.reconnectGoogle ? { reconnectGoogle: true } : {}) });
    } finally { db?.release(); }
  };
}

/** Public lookup for link previews. Only a live, public event's title, time and city; never the venue, link, guests or anything for other visibility. */
export function createEventCardHandler(pool) {
  const limit = createRateLimiter({ windowMs: 60_000, max: 240 });
  return async function card(request, response) {
    const ip = String(request.headers['x-ledgerline-client-ip'] ?? request.socket?.remoteAddress ?? 'x');
    if (!limit(ip).allowed) return send(response, 429, { error: 'Too many tries.' });
    const slug = new URL(request.url, 'http://localhost').searchParams.get('slug') ?? '';
    if (!/^[a-z0-9][a-z0-9-]{2,79}$/.test(slug)) return send(response, 404, { error: 'Not found.' });
    try {
      const { rows } = await pool.query(`SELECT title, starts_at, tz, format, city, country FROM events e WHERE slug=$1 AND visibility='public' AND status='live' AND (to_jsonb(e)->>'excluded_from_discovery') IS DISTINCT FROM 'true'`, [slug]);
      if (!rows[0]) return send(response, 404, { error: 'Not found.' });
      const e = rows[0];
      send(response, 200, { title: e.title, startsAt: new Date(e.starts_at).toISOString(), tz: e.tz, format: e.format, place: e.format === 'online' ? 'Online' : [e.city, e.country].filter(Boolean).join(', ') });
    } catch { send(response, 503, { error: 'Unavailable.' }); }
  };
}

/** Public calendar feed of live public events, optionally for one city. Same visibility as a link preview: no venue, meeting link or guests. */
export function createEventFeedHandler(pool, { origin = 'https://ledgerline.app', now = () => new Date() } = {}) {
  const limit = createRateLimiter({ windowMs: 60_000, max: 30 });
  return async function feed(request, response) {
    const ip = String(request.headers['x-ledgerline-client-ip'] ?? request.socket?.remoteAddress ?? 'x');
    if (!limit(ip).allowed) return send(response, 429, { error: 'Too many tries.' });
    const wanted = (new URL(request.url, 'http://localhost').searchParams.get('city') ?? '').trim().slice(0, 80);
    const city = wanted ? CITIES.find((c) => (c.name ?? c[0]).toLowerCase() === wanted.toLowerCase()) : null;
    if (wanted && !city) return send(response, 404, { error: 'Unknown city.' });
    const cityName = city ? (city.name ?? city[0]) : null;
    try {
      const { rows } = await pool.query(`SELECT e.id, e.slug, e.title, e.about, e.starts_at, e.ends_at, e.format, e.city, e.country FROM events e
        WHERE e.visibility='public' AND e.status='live' AND (to_jsonb(e)->>'excluded_from_discovery') IS DISTINCT FROM 'true' AND e.ends_at > now()
          AND ($1::text IS NULL OR lower(e.city)=lower($1)) ORDER BY e.starts_at, e.id LIMIT 200`, [cityName]);
      const text = icsFeed(rows, { name: cityName ? `Ledgerline events in ${cityName}` : 'Ledgerline events', origin, now: now() });
      response.writeHead(200, {
        'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="ledgerline-events.ics"',
        'Cache-Control': 'public, max-age=900', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'",
      });
      response.end(text);
    } catch { send(response, 503, { error: 'Unavailable.' }); }
  };
}
