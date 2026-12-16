/* Events: Discover, event pages, registration, waitlist, tickets, door check-in, team roles and messages.
   Every rule is checked here, on the server. The pages only show what these functions return. Process only: no results, no signals. */
import { randomUUID } from 'node:crypto';
import { can, cleanFormFields, cleanLine, cleanText, hashToken, icsFor, isToken, newTicket, normaliseCode, randomSuffix, shapeEvent, slugify, ticketToken, ticketUrl, validateAnswers, storedVenuePin, venueCoordinates, shiftLocal } from './events-core.js';
import { submitEventReport } from './event-moderation.js';
import { cityByKey } from './event-cities.js';
import { allowedText } from './notifications.js';
import { canContactHost } from './event-contact.js';
import { hostCalendarEventId, meetDetails as meetDetailsOf, sameMeetDetails } from './event-meet.js';

const fail = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const OFFER_HOURS = 12;
const REAPPLY_MS = 24 * 60 * 60 * 1000;
const declinedRetryAt = (reg) => reg?.status === 'declined' ? new Date(+new Date(reg.updated_at) + REAPPLY_MS) : null;
const COVERS = ['minimal', 'rose', 'lagoon', 'ember', 'fern', 'orchid'];
const VISIBILITY = ['public', 'club', 'unlisted'];
const AUDIENCES = { going: ['going', 'checked_in'], waitlist: ['waitlisted', 'offered'], pending: ['pending'] };
const SEATED = ['going', 'checked_in', 'offered'];
const iso = (d) => (d ? new Date(d).toISOString() : null);

/** `q(sql, params)` returns rows and runs inside one transaction. `effects` collects mail, push and calendar work to run after COMMIT. */
export function eventsStore(q, { identify = async () => ({}), lookupUid = async () => null, origin = 'https://ledgerline.app', env = process.env, now = () => new Date() } = {}) {
  const effects = [];
  const later = (fn) => effects.push(fn);

  const one = async (sql, params) => (await q(sql, params))[0];
  const names = async (ids) => {
    const list = [...new Set(ids.filter(Boolean))];
    if (!list.length) return new Map();
    const rows = await q(`SELECT user_id, coalesce(nullif(display_name,''),'A Ledgerline member') AS name FROM user_profile WHERE user_id = ANY($1::text[])`, [list]);
    return new Map(list.map((id) => [id, rows.find((r) => r.user_id === id)?.name ?? 'A Ledgerline member']));
  };

  async function load(slug, { lock = false } = {}) {
    const e = await one(`SELECT * FROM events WHERE slug=$1 ${lock ? 'FOR UPDATE' : ''}`, [String(slug ?? '')]);
    if (!e) throw fail(404, 'This event was not found.');
    return e;
  }
  const roleOf = async (eventId, uid) => (await one('SELECT role FROM event_roles WHERE event_id=$1 AND user_id=$2', [eventId, uid]))?.role ?? null;
  const regOf = (eventId, uid) => one('SELECT * FROM event_registrations WHERE event_id=$1 AND user_id=$2', [eventId, uid]);
  const taken = async (eventId) => (await one(`SELECT count(*)::int AS n FROM event_registrations WHERE event_id=$1 AND status = ANY($2::text[])`, [eventId, SEATED])).n;
  const isClubMember = async (clubId, uid) => Boolean(clubId) && Boolean(await one('SELECT 1 FROM club_members WHERE club_id=$1 AND user_id=$2', [clubId, uid]));

  /** Unlisted events open by link. Club-only events open only for the club's members, the team and people already registered. */
  async function canSee(e, uid, role, reg) {
    if (role || reg) return true;
    if (e.visibility === 'club') return isClubMember(e.host_club_id, uid);
    return true;
  }
  async function need(slug, uid, action, { lock = false } = {}) {
    const e = await load(slug, { lock });
    const role = await roleOf(e.id, uid);
    if (!can(role, action, e)) throw fail(role ? 403 : 404, role ? 'Your role cannot do that.' : 'This event was not found.');
    return { e, role };
  }

  /* ---- notifications and mail, run after COMMIT ---- */
  const ping = (uid, kind, title, body, e, dedupe = null) => later(async (d) => d.notify?.(uid, kind, { title, body, target: '/e/' + e.slug, dedupe, eventId: e.id }));
  const when = (e) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: e.tz }).format(new Date(e.starts_at));
  const mailGuest = (uid, kind, e, extra = {}) => later(async (d) => d.mailEvent?.(uid, kind, e, extra));

  async function ticketFor(reg, e) {
    const existing = await one('SELECT * FROM event_tickets WHERE registration_id=$1', [reg.id]);
    if (existing) return existing;
    for (let attempt = 0; attempt < 5; attempt++) {
      const t = newTicket(env);
      const row = await one(`INSERT INTO event_tickets (event_id, registration_id, token_hash, token_enc, short_code) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT DO NOTHING RETURNING *`, [e.id, reg.id, t.hash, t.enc, t.code]);
      if (row) return row;
    }
    throw fail(503, 'Could not create the ticket. Try again.');
  }

  /** Seats freed or added: turn lapsed offers into nothing, then offer the oldest waiting guests a seat for 12 hours. */
  async function promote(e) {
    await q(`UPDATE event_registrations SET status='cancelled', offer_expires_at=NULL, updated_at=now() WHERE event_id=$1 AND status='offered' AND offer_expires_at < now()`, [e.id]);
    if (e.status !== 'live') return;
    let free = e.capacity == null ? 0 : e.capacity - await taken(e.id);
    while (free > 0) {
      const next = await one(`SELECT id, user_id FROM event_registrations WHERE event_id=$1 AND status='waitlisted' ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`, [e.id]);
      if (!next) break;
      await q(`UPDATE event_registrations SET status='offered', offer_expires_at=now()+make_interval(hours=>$2), updated_at=now() WHERE id=$1`, [next.id, OFFER_HOURS]);
      ping(next.user_id, 'event_updates', 'A place opened for you', `${e.title}: confirm within ${OFFER_HOURS} hours to keep your place.`, e, 'offer:' + next.id);
      free--;
    }
  }

  async function seat(e, reg, by = null) {
    const row = await one(`UPDATE event_registrations SET status='going', offer_expires_at=NULL, decided_by=coalesce($2,decided_by), updated_at=now() WHERE id=$1 RETURNING *`, [reg.id, by]);
    await ticketFor(row, e);
    return row;
  }

  /** Runs optional work (a table the host may not have created yet) without letting a failure abort the request's transaction. */
  async function safely(fn) {
    try { await q('SAVEPOINT optional'); const r = await fn(); await q('RELEASE SAVEPOINT optional'); return r; }
    catch { await q('ROLLBACK TO SAVEPOINT optional').catch(() => {}); return null; }
  }

  /** What the host can learn about interest in the event. Counts and shares only; answers are tallied, never listed. */
  async function insights(e, fields) {
    const rows = await q('SELECT status, answers, created_at FROM event_registrations WHERE event_id=$1 ORDER BY created_at LIMIT 5000', [e.id]);
    const views = await safely(async () => (await one('SELECT count(DISTINCT user_id)::int AS n FROM event_views WHERE event_id=$1', [e.id])).n);
    const funnel = {};
    for (const r of rows) funnel[r.status] = (funnel[r.status] ?? 0) + 1;
    const live = rows.filter((r) => !['cancelled', 'declined'].includes(r.status));
    const byDay = new Map();
    for (const r of rows) { const d = new Date(r.created_at).toISOString().slice(0, 10); byDay.set(d, (byDay.get(d) ?? 0) + 1); }
    const days = [], today = new Date(now()); today.setUTCHours(0, 0, 0, 0);
    let running = rows.filter((r) => +new Date(r.created_at) < +today - 29 * 864e5).length;
    for (let i = 29; i >= 0; i--) { const d = new Date(+today - i * 864e5).toISOString().slice(0, 10); running += byDay.get(d) ?? 0; days.push({ day: d, n: byDay.get(d) ?? 0, total: running }); }
    const choices = fields.filter((f) => f.type === 'choice').map((f) => ({ label: f.label, options: f.options.map((o) => ({ option: o, n: live.filter((r) => (r.answers ?? []).some((a) => a.id === f.id && a.value === o)).length })) }));
    const going = (funnel.going ?? 0) + (funnel.checked_in ?? 0);
    return { views, signups: rows.length, funnel, days, choices, rates: {
      conversion: views ? Math.min(1, live.length / views) : null,
      checkIn: going ? (funnel.checked_in ?? 0) / going : null,
      fill: e.capacity ? going / e.capacity : null,
    } };
  }

  /* ---- reading ---- */
  async function counts(eventId) {
    const rows = await q(`SELECT status, count(*)::int AS n FROM event_registrations WHERE event_id=$1 GROUP BY status`, [eventId]);
    const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    return { going: (by.going ?? 0) + (by.checked_in ?? 0), checkedIn: by.checked_in ?? 0, pending: by.pending ?? 0, waitlist: (by.waitlisted ?? 0) + (by.offered ?? 0), offered: by.offered ?? 0 };
  }

  async function discover(uid) {
    const rows = await q(`SELECT e.*, (SELECT count(*)::int FROM event_registrations g WHERE g.event_id=e.id AND g.status IN ('going','checked_in')) AS going_count,
        r.status AS my_status, (SELECT role FROM event_roles x WHERE x.event_id=e.id AND x.user_id=$1) AS my_role
      FROM events e LEFT JOIN event_registrations r ON r.event_id=e.id AND r.user_id=$1
      WHERE e.visibility='public' AND e.status='live' AND (to_jsonb(e)->>'excluded_from_discovery') IS DISTINCT FROM 'true' AND e.ends_at > now() ORDER BY e.starts_at, e.id LIMIT 120`, [uid]);
    const hosts = await names(rows.map((r) => r.host_user_id));
    const fl = await flags(uid, rows);
    return {
      events: rows.map((e) => ({ saved: fl.saved.has(e.id), following: followed(fl, e), ...shapeEvent(e, { role: e.my_role, status: e.my_status }), venue: e.venue_public && e.format === 'in_person' ? e.venue_private : undefined, venuePin: e.venue_public ? storedVenuePin(e) ?? undefined : undefined, going: e.going_count, host: hosts.get(e.host_user_id), myStatus: e.my_status ?? null, myRole: e.my_role ?? null })),
    };
  }

  const ownedClubs = async (uid) => ({ clubs: await q('SELECT id::text AS id, name FROM clubs WHERE owner_id=$1 ORDER BY name LIMIT 50', [uid]) });

  async function mine(uid) {
    const rows = await q(`SELECT e.*, r.status AS my_status, ro.role AS my_role,
        (SELECT count(*)::int FROM event_registrations g WHERE g.event_id=e.id AND g.status IN ('going','checked_in')) AS going_count
      FROM events e LEFT JOIN event_registrations r ON r.event_id=e.id AND r.user_id=$1 LEFT JOIN event_roles ro ON ro.event_id=e.id AND ro.user_id=$1
      WHERE (ro.user_id IS NOT NULL OR (r.user_id IS NOT NULL AND r.status <> 'cancelled'))
      ORDER BY e.starts_at DESC, e.id LIMIT 200`, [uid]);
    const hosts = await names(rows.map((r) => r.host_user_id));
    const mineIds = new Set(rows.map((r) => r.id));
    const saved = (await safely(async () => q(`SELECT e.*, r.status AS my_status, ro.role AS my_role,
        (SELECT count(*)::int FROM event_registrations g WHERE g.event_id=e.id AND g.status IN ('going','checked_in')) AS going_count
      FROM event_saves s JOIN events e ON e.id=s.event_id
      LEFT JOIN event_registrations r ON r.event_id=e.id AND r.user_id=$1
      LEFT JOIN event_roles ro ON ro.event_id=e.id AND ro.user_id=$1
      WHERE s.user_id=$1 AND (e.visibility<>'club' OR r.user_id IS NOT NULL OR ro.user_id IS NOT NULL
        OR EXISTS (SELECT 1 FROM club_members cm WHERE cm.club_id=e.host_club_id AND cm.user_id=$1))
      ORDER BY (e.ends_at <= now() OR e.status='cancelled'),
        CASE WHEN e.ends_at > now() AND e.status='live' THEN e.starts_at END ASC,
        CASE WHEN e.ends_at <= now() OR e.status='cancelled' THEN e.starts_at END DESC, e.id LIMIT 100`, [uid]))) ?? [];
    const savedHosts = await names(saved.map((r) => r.host_user_id));
    const stats = await hostStats(uid);
    return { hostStats: stats, saved: saved.map((e) => ({ ...shapeEvent(e, {}), myStatus: e.my_status ?? null, myRole: e.my_role ?? null, past: new Date(e.ends_at) <= now(), going: e.going_count, host: savedHosts.get(e.host_user_id), saved: true, alsoMine: mineIds.has(e.id) })), events: rows.map((e) => {
      const past = new Date(e.ends_at) <= now();
      return { ...shapeEvent(e, { role: e.my_role, status: e.my_status }), going: e.going_count, host: hosts.get(e.host_user_id), myStatus: e.my_status ?? null, myRole: e.my_role ?? null, past,
        canOpenCheckIn: !past && e.status === 'live' && e.format === 'in_person' && can(e.my_role, 'scan', e) };
    }) };
  }

  async function coverImage(uid, slug, size, version = null) {
    // Read bytes and visibility in one snapshot, including during a cover/visibility edit.
    const row = await one(`SELECT i.${size === 'thumb' ? 'thumbnail' : 'image'} AS bytes
      FROM events e JOIN event_cover_images i ON i.event_id=e.id
      WHERE e.slug=$1 AND e.cover_image_version IS NOT NULL
        AND ($3::text IS NULL OR e.cover_image_version::text=$3)
        AND (e.visibility <> 'club'
          OR EXISTS (SELECT 1 FROM event_roles r WHERE r.event_id=e.id AND r.user_id=$2)
          OR EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id=e.id AND r.user_id=$2)
          OR EXISTS (SELECT 1 FROM club_members m WHERE m.club_id=e.host_club_id AND m.user_id=$2))`, [slug, uid, version]);
    if (!row) throw fail(404, 'No cover image.');
    return { type: 'image/jpeg', data: row.bytes.toString('base64') };
  }

  // Only the signed-in attendee’s registration is read; no ticket secret or guest list.
  async function myTicketStatus(uid, slug) {
    const row = await one(`SELECT e.status AS event_status, r.id, r.status, r.checked_in_at
      FROM events e JOIN event_registrations r ON r.event_id=e.id AND r.user_id=$2
      WHERE e.slug=$1`, [slug, uid]);
    if (!row) throw fail(404, 'This ticket was not found.');
    return { eventStatus: row.event_status, registrationId: row.id, status: row.status, checkedInAt: iso(row.checked_in_at) };
  }

  const activeMeetHost = (e, uid, role) => role === 'host' && e.host_user_id === uid && e.status === 'live' && e.format === 'online' && new Date(e.ends_at) >= now();
  async function googleMeetInfo(e, uid, role) {
    if (!activeMeetHost(e, uid, role)) return undefined;
    const connected = Boolean(await one('SELECT 1 FROM event_google_tokens WHERE user_id=$1', [uid]));
    return { available: !e.meeting_url_private, connected };
  }

  async function setMeetingLink(uid, slug, input) {
    const e = await load(slug, { lock: true });
    const role = await roleOf(e.id, uid);
    if (role !== 'host' || e.host_user_id !== uid) throw fail(role ? 403 : 404, role ? 'Only the host can change the online meeting link.' : 'This event was not found.');
    if (!activeMeetHost(e, uid, role)) throw fail(409, 'Only active online events can change their meeting link.');
    if (typeof input.expectedLink !== 'string' || input.expectedLink !== (e.meeting_url_private ?? '')) {
      throw fail(409, 'The meeting link changed. Reload the event before editing it.');
    }
    if (typeof input.meetingUrl !== 'string') throw fail(422, 'Enter a valid https:// meeting link.');
    const value = input.meetingUrl.trim();
    let meetingUrl = '';
    if (value) {
      let parsed;
      try { parsed = new URL(value); } catch { /* Field error below. */ }
      if (!/^https:\/\//i.test(value) || /\s/.test(value) || !parsed || parsed.protocol !== 'https:' || !parsed.hostname ||
          parsed.username || parsed.password || parsed.href.length > 500) {
        throw fail(422, 'Enter a valid https:// meeting link without a username or password.');
      }
      meetingUrl = parsed.href;
    }
    if (meetingUrl === (e.meeting_url_private ?? '')) return { meetingUrl };
    const row = await one('UPDATE events SET meeting_url_private=$2, updated_at=now() WHERE id=$1 RETURNING *', [e.id, meetingUrl]);
    for (const r of await q(`SELECT * FROM event_registrations WHERE event_id=$1 AND status IN ('going','checked_in')`, [e.id])) {
      ping(r.user_id, 'event_updates', 'Meeting link updated', 'Open the event page for the latest meeting details.', row, 'meeting:' + r.id + ':' + +new Date(row.updated_at));
      if (r.google_event_id) later(async (d) => d.calendar?.sync?.(r.user_id, row, r));
    }
    return { meetingUrl };
  }

  async function prepareGoogleMeet(uid, slug, expected) {
    const e = await load(slug, { lock: true });
    const role = await roleOf(e.id, uid);
    if (role !== 'host' || e.host_user_id !== uid) throw fail(role ? 403 : 404, role ? 'Only the event host can create a Google Meet.' : 'This event was not found.');
    if (!activeMeetHost(e, uid, role)) throw fail(409, 'Only active online events can have a Google Meet created.');
    if (e.meeting_url_private) throw fail(409, 'A meeting link is already saved. Reload to see it.');
    if (!sameMeetDetails(e, expected)) throw fail(409, 'Event details changed. Reload and review them before creating the Meet.');
    if (!await one('SELECT 1 FROM event_google_tokens WHERE user_id=$1', [uid])) throw fail(409, 'Connect Google Calendar before creating a Meet.', { reconnectGoogle: true });
    if (!e.host_google_event_id) {
      e.host_google_event_id = hostCalendarEventId(e.id);
      await q('UPDATE events SET host_google_event_id=$2 WHERE id=$1', [e.id, e.host_google_event_id]);
    }
    return e;
  }

  async function finishGoogleMeet(uid, target, result) {
    const e = await one('SELECT * FROM events WHERE id=$1 FOR UPDATE', [target.id]);
    if (!e || e.status === 'cancelled') return { orphaned: true };
    if (!activeMeetHost(e, uid, await roleOf(e.id, uid)) || !sameMeetDetails(e, meetDetailsOf(target)) || e.host_google_event_id !== target.host_google_event_id) {
      throw fail(409, 'Event details changed. Reload and review them before finishing the Meet.');
    }
    if (e.meeting_url_private && e.meeting_url_private !== result.meetingUrl) throw fail(409, 'Another meeting link is already saved. It was not replaced.');
    if (result.status === 'ready' && !e.meeting_url_private) {
      await q('UPDATE events SET meeting_url_private=$2, updated_at=now() WHERE id=$1', [e.id, result.meetingUrl]);
    }
    return { status: result.status, ...(result.status === 'ready' ? { meetingUrl: result.meetingUrl } : {}) };
  }

  /** Saved and followed flags for a list of event rows. Missing tables just mean nothing is saved or followed yet. */
  async function flags(uid, rows) {
    const ids = rows.map((r) => r.id);
    const saved = new Set(ids.length ? (await safely(async () => (await q('SELECT event_id FROM event_saves WHERE user_id=$1 AND event_id = ANY($2::uuid[])', [uid, ids])).map((r) => r.event_id)) ?? []) : []);
    const f = (await safely(async () => q('SELECT host_user_id, club_id::text AS club_id FROM event_follows WHERE user_id=$1', [uid]))) ?? [];
    return { saved, hosts: new Set(f.map((x) => x.host_user_id).filter(Boolean)), clubs: new Set(f.map((x) => x.club_id).filter(Boolean)) };
  }
  const followed = (fl, e) => fl.hosts.has(e.host_user_id) || (e.host_club_id != null && fl.clubs.has(String(e.host_club_id)));

  async function setSaved(uid, slug, on) {
    const e = await load(slug);
    const role = await roleOf(e.id, uid), reg = await regOf(e.id, uid);
    if (!await canSee(e, uid, role, reg)) throw fail(404, 'This event was not found.');
    const ok = await safely(async () => {
      if (on) await q('INSERT INTO event_saves (event_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [e.id, uid]);
      else await q('DELETE FROM event_saves WHERE event_id=$1 AND user_id=$2', [e.id, uid]);
      return true;
    });
    if (!ok) throw fail(503, 'Saving events is not available yet.');
    return { saved: Boolean(on) };
  }

  async function setFollow(uid, slug, target, on) {
    const e = await load(slug);
    const role = await roleOf(e.id, uid), reg = await regOf(e.id, uid);
    if (!await canSee(e, uid, role, reg)) throw fail(404, 'This event was not found.');
    if (!['host', 'club'].includes(target)) throw fail(400, 'Choose a host or a club to follow.');
    if (target === 'host' && e.host_user_id === uid) throw fail(400, 'You cannot follow yourself.');
    if (target === 'club' && !e.host_club_id) throw fail(400, 'This event has no club.');
    const ok = await safely(async () => {
      if (target === 'host') {
        if (on) await q('INSERT INTO event_follows (user_id, host_user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, e.host_user_id]);
        else await q('DELETE FROM event_follows WHERE user_id=$1 AND host_user_id=$2', [uid, e.host_user_id]);
      } else if (on) await q('INSERT INTO event_follows (user_id, club_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, e.host_club_id]);
      else await q('DELETE FROM event_follows WHERE user_id=$1 AND club_id=$2', [uid, e.host_club_id]);
      return true;
    });
    if (!ok) throw fail(503, 'Following is not available yet.');
    return { following: Boolean(on), target };
  }

  async function feedback(uid, slug, { rating, comment = '' }) {
    const e = await load(slug);
    const reg = await regOf(e.id, uid);
    if (reg?.status !== 'checked_in') throw fail(403, 'Only guests who checked in can leave feedback.');
    if (new Date(e.ends_at) > now()) throw fail(409, 'Feedback opens when the event ends.');
    const n = Number(rating);
    if (!Number.isInteger(n) || n < 1 || n > 5) throw fail(400, 'Pick a rating from 1 to 5.');
    const text = cleanText(comment, 301);
    if (text.length > 300) throw fail(422, 'Keep the comment to 300 characters.');
    if (text && !allowedText('event_messages', text)) throw fail(422, 'Feedback is about the event: venue, time, format. No trade calls, signals or results.');
    const ok = await safely(async () => { await q(`INSERT INTO event_feedback (event_id, user_id, rating, comment) VALUES ($1,$2,$3,$4)
      ON CONFLICT (event_id, user_id) DO UPDATE SET rating=EXCLUDED.rating, comment=EXCLUDED.comment`, [e.id, uid, n, text]); return true; });
    if (!ok) throw fail(503, 'Feedback is not available yet.');
    return { rating: n, comment: text };
  }

  async function feedbackSummary(e) {
    return await safely(async () => {
      const rows = await q('SELECT rating, comment, created_at FROM event_feedback WHERE event_id=$1 ORDER BY created_at DESC LIMIT 500', [e.id]);
      const dist = [1, 2, 3, 4, 5].map((n) => rows.filter((r) => r.rating === n).length);
      return { count: rows.length, average: rows.length ? rows.reduce((a, r) => a + r.rating, 0) / rows.length : null, distribution: dist,
        comments: rows.filter((r) => r.comment).slice(0, 10).map((r) => ({ rating: r.rating, text: r.comment, at: iso(r.created_at) })) };
    });
  }

  /* ---- agenda, resources, recap, series ---- */
  const RESOURCE_MAX = 6;
  function cleanResources(input) {
    if (!Array.isArray(input) || input.length > RESOURCE_MAX) throw fieldError('resources', `Add up to ${RESOURCE_MAX} links.`);
    return input.map((r) => {
      const label = cleanLine(r?.label, 80), url = cleanLine(r?.url, 500);
      if (!label || !/^https:\/\/[^\s]{3,}$/i.test(url)) throw fieldError('resources', 'Each link needs a name and an address starting with https://.');
      return { label, url };
    });
  }
  /** Saves agenda and links when the request carries them. Saying nothing leaves them alone. */
  async function saveDetails(eventId, input) {
    if (input.agenda === undefined && input.resources === undefined) return;
    const agenda = input.agenda === undefined ? undefined : cleanText(input.agenda, 2000);
    const resources = input.resources === undefined ? undefined : cleanResources(input.resources);
    if (agenda && !allowedText('event_messages', agenda)) throw fieldError('agenda', 'The agenda covers logistics and topics only. No trade calls, signals or results.');
    if (resources && !allowedText('event_messages', ...resources.map((r) => r.label))) throw fieldError('resources', 'Link names cannot mention trade calls, signals or results.');
    const ok = await safely(async () => {
      await q(`INSERT INTO event_details (event_id, agenda, resources) VALUES ($1, coalesce($2,''), coalesce($3::jsonb,'[]'::jsonb))
        ON CONFLICT (event_id) DO UPDATE SET agenda=coalesce($2, event_details.agenda), resources=coalesce($3::jsonb, event_details.resources)`, [eventId, agenda ?? null, resources === undefined ? null : JSON.stringify(resources)]);
      return true;
    });
    if (!ok && (agenda || resources?.length)) throw fail(503, 'Agenda and links are not available yet.');
  }
  const detailsOf = async (eventId) => (await safely(() => one('SELECT agenda, resources, recap, recap_at FROM event_details WHERE event_id=$1', [eventId]))) ?? { agenda: '', resources: [], recap: '', recap_at: null };

  async function postRecap(actor, slug, text) {
    const { e } = await need(slug, actor, 'message');
    if (e.status !== 'live') throw fail(409, 'A cancelled event cannot have a recap.');
    if (new Date(e.ends_at) > now()) throw fail(409, 'You can post a recap once the event has ended.');
    const body = cleanText(text, 1501);
    if (!body) throw fail(400, 'Write the recap first.');
    if (body.length > 1500) throw fail(422, 'Keep the recap to 1,500 characters.');
    if (!allowedText('event_messages', body)) throw fail(422, 'A recap covers what was discussed and what is next. No trade calls, signals or results.');
    const first = !(await detailsOf(e.id)).recap_at;
    const ok = await safely(async () => {
      await q(`INSERT INTO event_details (event_id, recap, recap_at) VALUES ($1,$2,now()) ON CONFLICT (event_id) DO UPDATE SET recap=EXCLUDED.recap, recap_at=coalesce(event_details.recap_at, now())`, [e.id, body]);
      return true;
    });
    if (!ok) throw fail(503, 'Recaps are not available yet.');
    if (first) for (const r of await q(`SELECT user_id FROM event_registrations WHERE event_id=$1 AND status IN ('going','checked_in')`, [e.id])) ping(r.user_id, 'event_updates', 'Recap posted', e.title, e, 'recap:' + e.id + ':' + r.user_id);
    return { ok: true };
  }

  /** Where this event sits in a repeating series, and the next session after it. */
  async function seriesOf(e) {
    return await safely(async () => {
      const mate = await one('SELECT series_id FROM event_series WHERE event_id=$1', [e.id]);
      if (!mate) return null;
      const rows = await q(`SELECT e.slug, e.starts_at FROM event_series s JOIN events e ON e.id=s.event_id WHERE s.series_id=$1 AND e.status='live' AND (to_jsonb(e)->>'excluded_from_discovery') IS DISTINCT FROM 'true' ORDER BY e.starts_at`, [mate.series_id]);
      const at = rows.findIndex((r) => r.slug === e.slug);
      if (rows.length < 2 || at < 0) return null;
      const next = rows.slice(at + 1).find((r) => new Date(r.starts_at) > now());
      return { position: at + 1, total: rows.length, next: next ? { slug: next.slug, startsAt: iso(next.starts_at) } : null };
    });
  }

  async function hostStats(uid) {
    return await safely(async () => {
      const r = await one(`SELECT count(DISTINCT e.id)::int AS events,
          count(*) FILTER (WHERE g.status IN ('going','checked_in'))::int AS guests,
          count(*) FILTER (WHERE g.status IN ('going','checked_in') AND e.ends_at < now())::int AS past_guests,
          count(*) FILTER (WHERE g.status='checked_in' AND e.ends_at < now())::int AS came
        FROM events e LEFT JOIN event_registrations g ON g.event_id=e.id WHERE e.host_user_id=$1 AND e.status='live'`, [uid]);
      if (!r || !r.events) return null;
      const repeat = await one(`SELECT count(*)::int AS n FROM (SELECT g.user_id FROM event_registrations g JOIN events e ON e.id=g.event_id
        WHERE e.host_user_id=$1 AND e.status='live' AND g.status='checked_in' GROUP BY g.user_id HAVING count(*) > 1) t`, [uid]);
      return { events: r.events, guests: r.guests, showRate: r.past_guests ? r.came / r.past_guests : null, returning: repeat?.n ?? 0 };
    });
  }

  /** Upcoming public and club-only events for one club. Club-only events show only to its members; unlisted events never appear. */
  async function clubEvents(uid, clubId) {
    if (!/^[0-9a-f-]{36}$/i.test(String(clubId))) throw fail(400, 'Choose a club.');
    const rows = await q(`SELECT e.*, (SELECT count(*)::int FROM event_registrations g WHERE g.event_id=e.id AND g.status IN ('going','checked_in')) AS going_count
      FROM events e WHERE e.host_club_id=$2 AND e.status='live' AND (to_jsonb(e)->>'excluded_from_discovery') IS DISTINCT FROM 'true' AND e.ends_at > now() AND e.visibility IN ('public','club')
        AND (e.visibility='public' OR EXISTS (SELECT 1 FROM club_members cm WHERE cm.club_id=e.host_club_id AND cm.user_id=$1))
      ORDER BY e.starts_at, e.id LIMIT 6`, [uid, clubId]);
    return { events: rows.map((e) => ({ ...shapeEvent(e, {}), going: e.going_count })) };
  }

  async function view(uid, slug) {
    let e = await load(slug);
    const role = await roleOf(e.id, uid);
    let reg = await regOf(e.id, uid);
    if (!await canSee(e, uid, role, reg)) throw fail(404, 'This event was not found.');
    if (reg?.status === 'offered' && new Date(reg.offer_expires_at) < now()) { // a lapsed offer: hand the seat on
      e = await load(slug, { lock: true });
      await promote(e);
      reg = await regOf(e.id, uid);
    }
    if (!role && e.status === 'live') await safely(() => q('INSERT INTO event_views (event_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [e.id, uid]));
    const fields = await q('SELECT id, type, label, options, required FROM event_form_fields WHERE event_id=$1 ORDER BY position', [e.id]);
    const c = await counts(e.id);
    const out = { event: shapeEvent(e, { role, status: reg?.status }), counts: { going: c.going, waitlist: c.waitlist }, form: fields,
      viewer: { role, status: reg?.status ?? null, offerExpiresAt: iso(reg?.offer_expires_at), registrationId: reg?.id ?? null, checkedInAt: iso(reg?.checked_in_at), reapplyAt: iso(declinedRetryAt(reg)) } };
    out.canContactHost = e.host_user_id !== uid && canContactHost(reg?.status);
    out.googleMeet = await googleMeetInfo(e, uid, role);
    { const fl = await flags(uid, [e]); out.saved = fl.saved.has(e.id); out.follow = { host: e.host_user_id === uid ? null : fl.hosts.has(e.host_user_id), club: e.host_club_id ? fl.clubs.has(String(e.host_club_id)) : null }; }
    if (reg?.status === 'waitlisted') out.viewer.position = (await one(`SELECT count(*)::int AS n FROM event_registrations WHERE event_id=$1 AND status='waitlisted' AND created_at <= (SELECT created_at FROM event_registrations WHERE id=$2)`, [e.id, reg.id])).n;
    out.series = await seriesOf(e);
    if (role || ['going', 'checked_in'].includes(reg?.status)) {
      const d = await detailsOf(e.id);
      if (d.agenda || d.resources.length) out.details = { agenda: d.agenda, resources: d.resources };
      if (d.recap) out.recap = { text: d.recap, at: iso(d.recap_at) };
    }
    if (reg?.status === 'checked_in' && new Date(e.ends_at) <= now()) out.feedback = { mine: await safely(async () => await one('SELECT rating, comment FROM event_feedback WHERE event_id=$1 AND user_id=$2', [e.id, uid])) ?? null };
    out.event.full = e.capacity != null && await taken(e.id) >= e.capacity;
    // Event visibility is already checked. Only the primary host's small profile photo
    // belongs in this header; no guest/co-host photos or profile identifiers are sent.
    const hosts = await q(`SELECT r.role, coalesce(nullif(p.display_name,''),'A Ledgerline member') AS name,
          CASE WHEN r.role='host' AND r.user_id=$2 THEN encode(p.profile_picture,'base64') END AS avatar
        FROM event_roles r LEFT JOIN user_profile p ON p.user_id=r.user_id
        WHERE r.event_id=$1 AND r.role IN ('host','co_host')
        ORDER BY r.role='host' DESC, r.created_at`, [e.id, e.host_user_id]);
    const club = e.host_club_id ? await one('SELECT id::text AS id, name FROM clubs WHERE id=$1', [e.host_club_id]) : null;
    out.hosts = hosts.map(({ name, role, avatar }) => ({ name, role, ...(avatar ? { avatar } : {}) }));
    out.club = club;
    if (reg && SEATED.includes(reg.status) && reg.status !== 'offered') {
      if (e.status === 'live' && new Date(e.ends_at) >= now()) {
        const connected = Boolean(await one('SELECT 1 FROM event_google_tokens WHERE user_id=$1', [uid]));
        out.calendar = { connected, synced: connected && Boolean(reg.google_event_id) };
      }
      const t = await one('SELECT * FROM event_tickets WHERE registration_id=$1', [reg.id]);
      if (t) out.ticket = { code: t.short_code, token: ticketToken(t, env), url: ticketUrl(origin, e.slug, ticketToken(t, env)), used: Boolean(t.used_at) };
    }
    if (e.show_guests || role) {
      const g = await q(`SELECT user_id FROM event_registrations WHERE event_id=$1 AND status IN ('going','checked_in') ORDER BY created_at LIMIT 40`, [e.id]);
      const gn = await names(g.map((x) => x.user_id));
      out.guests = g.map((x) => gn.get(x.user_id)); // names only
    }
    if (role) out.permissions = Object.fromEntries(['seeAnswers', 'seeFullList', 'decide', 'scan', 'edit', 'message', 'invite', 'changeRoles', 'setPermissions', 'cancel'].map((a) => [a, can(role, a, e)]));
    return out;
  }

  async function report(uid, slug, body) {
    const e = await load(slug, { lock: true });
    if (!await canSee(e, uid, await roleOf(e.id, uid), await regOf(e.id, uid))) throw fail(404, 'This event was not found.');
    return submitEventReport(q, e, uid, body);
  }

  /* ---- registering ---- */
  async function register(uid, slug, given) {
    let e = await load(slug, { lock: true });
    const role = await roleOf(e.id, uid);
    let reg = await regOf(e.id, uid);
    if (!await canSee(e, uid, role, reg)) throw fail(404, 'This event was not found.');
    if (e.status !== 'live') throw fail(409, 'This event was cancelled.');
    if (new Date(e.ends_at) <= now()) throw fail(409, 'This event has ended.');
    if (reg && ['going', 'checked_in', 'pending', 'waitlisted', 'offered'].includes(reg.status)) return { status: reg.status, already: true };
    const retryAt = declinedRetryAt(reg);
    if (retryAt && retryAt > now()) {
      throw fail(429, 'You can request to join again 24 hours after the host declined your request.', { retryAt: retryAt.toISOString() });
    }
    const fields = await q('SELECT id, type, label, options, required FROM event_form_fields WHERE event_id=$1 ORDER BY position', [e.id]);
    const checked = validateAnswers(fields, given);
    if (!checked.ok) throw fail(422, 'Check the highlighted answers.', { problems: checked.problems });
    await promote(e);
    const full = e.capacity != null && await taken(e.id) >= e.capacity;
    let status;
    if (e.require_approval || retryAt) status = 'pending';
    else if (!full) status = 'going';
    else if (e.waitlist) status = 'waitlisted';
    else throw fail(409, 'This event is full.');
    const row = reg
      ? await one(`UPDATE event_registrations SET status=$2, answers=$3::jsonb, offer_expires_at=NULL, decided_by=NULL, checked_in_at=NULL, created_at=now(), updated_at=now() WHERE id=$1 RETURNING *`, [reg.id, status, JSON.stringify(checked.answers)])
      : await one(`INSERT INTO event_registrations (event_id, user_id, status, answers) VALUES ($1,$2,$3,$4::jsonb) RETURNING *`, [e.id, uid, status, JSON.stringify(checked.answers)]);
    if (status === 'going') { await ticketFor(row, e); ping(uid, 'event_updates', 'You are going', `${e.title}, ${when(e)}.`, e); mailGuest(uid, 'confirmed', e); later(async (d) => d.calendar?.sync?.(uid, e, row)); }
    if (status === 'pending') { ping(uid, 'event_updates', 'Request sent', `${e.title}: the host will reply soon.`, e); mailGuest(uid, 'requested', e);
      for (const t of await q(`SELECT user_id FROM event_roles WHERE event_id=$1 AND role IN ('host','co_host')`, [e.id])) ping(t.user_id, 'event_hosting', 'New request to join', e.title, e, 'req:' + row.id + ':' + iso(row.created_at)); }
    if (status === 'waitlisted') ping(uid, 'event_updates', 'You are on the waitlist', `${e.title}: we will tell you when a place opens.`, e);
    return { status };
  }

  async function confirmOffer(uid, slug) {
    const e = await load(slug, { lock: true });
    const reg = await regOf(e.id, uid);
    if (reg && ['going', 'checked_in'].includes(reg.status)) return { status: 'going', already: true };
    if (e.status !== 'live' || new Date(e.ends_at) < now()) throw fail(409, 'This event is no longer active.');
    if (!reg || reg.status !== 'offered') throw fail(409, 'There is no place waiting for you.');
    // Not thrown: a thrown error rolls the transaction back and the seat would never move on. The API turns this into a 409 after COMMIT.
    if (new Date(reg.offer_expires_at) < now()) { await promote(e); return { status: 'expired', message: 'The 12 hours to confirm have passed. The place went to the next person.' }; }
    const row = await seat(e, reg);
    ping(uid, 'event_updates', 'You are going', `${e.title}, ${when(e)}.`, e); mailGuest(uid, 'confirmed', e); later(async (d) => d.calendar?.sync?.(uid, e, row));
    return { status: 'going' };
  }

  async function cancelMine(uid, slug) {
    const e = await load(slug, { lock: true });
    const reg = await regOf(e.id, uid);
    if (!reg || !['going', 'pending', 'waitlisted', 'offered'].includes(reg.status)) throw fail(409, 'You are not registered for this event.');
    await q(`UPDATE event_registrations SET status='cancelled', offer_expires_at=NULL, updated_at=now() WHERE id=$1`, [reg.id]);
    await q('DELETE FROM event_tickets WHERE registration_id=$1', [reg.id]); // a cancelled ticket stops working at the door
    if (reg.google_event_id) later(async (d) => d.calendar?.remove?.(uid, reg.google_event_id));
    await promote(e);
    return { status: 'cancelled' };
  }

  async function removeGuest(actor, slug, registrationId, checkedInAt, registrationUpdatedAt) {
    const { e } = await need(slug, actor, 'removeGuest', { lock: true });
    if (e.host_user_id !== actor) throw fail(403, 'Only the host can remove a guest.');
    if (e.status !== 'live' || new Date(e.ends_at) <= now()) throw fail(409, 'This event is no longer active.');
    if (typeof registrationId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(registrationId)) throw fail(404, 'Guest not found.');
    const reg = await one('SELECT * FROM event_registrations WHERE id=$1 AND event_id=$2 FOR UPDATE', [registrationId, e.id]);
    if (!reg) throw fail(404, 'Guest not found.');
    if (reg.user_id !== actor && await roleOf(e.id, reg.user_id)) throw fail(409, 'Only guests outside the event team can be removed here.');
    const matches = checkedInAt
      ? reg.status === 'checked_in' && checkedInAt === iso(reg.checked_in_at)
      : reg.status === 'going' && registrationUpdatedAt && registrationUpdatedAt === iso(reg.updated_at);
    if (!matches) throw fail(409, 'This registration changed. Refresh the guest list before removing it.');
    // Keep the registration and its check-in time for the existing attendance history.
    await q(`UPDATE event_registrations SET status='cancelled', decided_by=$2, offer_expires_at=NULL,
      google_event_id=NULL, updated_at=now() WHERE id=$1`, [reg.id, actor]);
    await q('DELETE FROM event_tickets WHERE registration_id=$1', [reg.id]);
    if (reg.google_event_id) later(async (d) => d.calendar?.remove?.(reg.user_id, reg.google_event_id));
    if (reg.user_id !== actor) ping(reg.user_id, 'event_updates', 'Registration removed', `${e.title}: the host removed your registration. Your ticket is no longer valid.`, e);
    await promote(e);
    return { status: 'cancelled' };
  }

  async function syncMine(uid, slug) {
    const e = await load(slug);
    const reg = await regOf(e.id, uid);
    if (e.status !== 'live' || new Date(e.ends_at) < now()) throw fail(409, 'This event is no longer active.');
    if (!reg || !['going', 'checked_in'].includes(reg.status)) throw fail(409, 'Register first, then add it to your calendar.');
    return { event: e, registration: reg };
  }

  async function decide(actor, slug, registrationId, approve, requestAt = null) {
    const { e } = await need(slug, actor, 'decide', { lock: true });
    const reg = await one('SELECT * FROM event_registrations WHERE id=$1 AND event_id=$2 FOR UPDATE', [registrationId, e.id]);
    if (reg && requestAt != null && requestAt !== iso(reg.created_at)) throw fail(409, 'This guest sent a newer request. Refresh the guest list.');
    if (reg?.decided_by && approve && ['going', 'checked_in', 'waitlisted', 'offered'].includes(reg.status)) {
      return { status: reg.status === 'checked_in' ? 'going' : reg.status, already: true };
    }
    if (reg?.status === 'declined' && !approve) return { status: 'declined', already: true };
    if (!reg || reg.status !== 'pending') throw fail(409, 'This request was already answered.');
    if (e.status !== 'live' || new Date(e.ends_at) < now()) throw fail(409, 'This event is no longer active.');
    if (!approve) {
      await q(`UPDATE event_registrations SET status='declined', decided_by=$2, updated_at=now() WHERE id=$1`, [reg.id, actor]);
      ping(reg.user_id, 'event_updates', 'Request declined', e.title, e);
      return { status: 'declined' };
    }
    // Still under the event lock: expire stale offers and give existing waiters priority.
    await promote(e);
    const full = e.capacity != null && await taken(e.id) >= e.capacity;
    if (full && !e.waitlist) throw fail(409, 'This event is full.');
    if (full) { await q(`UPDATE event_registrations SET status='waitlisted', decided_by=$2, updated_at=now() WHERE id=$1`, [reg.id, actor]); ping(reg.user_id, 'event_updates', 'Approved, on the waitlist', e.title, e); return { status: 'waitlisted' }; }
    const row = await seat(e, reg, actor);
    ping(reg.user_id, 'event_updates', 'Request approved', `${e.title}, ${when(e)}. ${e.format === 'online' ? 'Open the event page for meeting details.' : 'Your ticket and venue details are ready.'}`, e); mailGuest(reg.user_id, 'approved', e); later(async (d) => d.calendar?.sync?.(reg.user_id, e, row));
    return { status: 'going' };
  }

  /* ---- door ---- */
  const publicGuest = async (reg) => (await names([reg.user_id])).get(reg.user_id);

  async function lookupTicket(e, { token, code }) {
    if (token) return one(`SELECT t.*, r.status AS reg_status, r.user_id, r.checked_in_at FROM event_tickets t JOIN event_registrations r ON r.id=t.registration_id WHERE t.event_id=$1 AND t.token_hash=$2`, [e.id, hashToken(token)]);
    const c = normaliseCode(code);
    return c ? one(`SELECT t.*, r.status AS reg_status, r.user_id, r.checked_in_at FROM event_tickets t JOIN event_registrations r ON r.id=t.registration_id WHERE t.event_id=$1 AND t.short_code=$2`, [e.id, c]) : null;
  }

  /** Single use: the status change is one atomic UPDATE ... WHERE status='going', so two scans cannot both succeed. */
  async function scan(actor, slug, { token, code, peek = false }) {
    const { e } = await need(slug, actor, 'scan');
    if (token !== undefined && !isToken(token)) return { result: 'not_on_list' };
    const t = await lookupTicket(e, { token, code });
    if (!t) return { result: 'not_on_list' };
    const name = await publicGuest(t);
    if (peek) return { result: t.reg_status === 'going' ? 'valid' : t.reg_status === 'checked_in' ? 'used' : 'not_on_list', name, at: iso(t.checked_in_at) };
    const won = await one(`UPDATE event_registrations SET status='checked_in', checked_in_at=now(), updated_at=now() WHERE id=$1 AND status='going' RETURNING checked_in_at`, [t.registration_id]);
    if (won) { await q('UPDATE event_tickets SET used_at=now(), used_by=$2 WHERE id=$1', [t.id, actor]); return { result: 'valid', name, at: iso(won.checked_in_at) }; }
    const now_ = await one('SELECT status, checked_in_at FROM event_registrations WHERE id=$1', [t.registration_id]);
    return now_?.status === 'checked_in' ? { result: 'used', name, at: iso(now_.checked_in_at) } : { result: 'not_on_list' };
  }

  async function checkin(actor, slug, registrationId, undo = false) {
    const { e } = await need(slug, actor, 'scan');
    const reg = await one('SELECT * FROM event_registrations WHERE id=$1 AND event_id=$2', [registrationId, e.id]);
    if (!reg) throw fail(404, 'Guest not found.');
    if (undo) {
      const row = await one(`UPDATE event_registrations SET status='going', checked_in_at=NULL, updated_at=now() WHERE id=$1 AND status='checked_in' RETURNING id`, [reg.id]);
      if (row) await q('UPDATE event_tickets SET used_at=NULL, used_by=NULL WHERE registration_id=$1', [reg.id]);
      return { status: row ? 'going' : reg.status };
    }
    const row = await one(`UPDATE event_registrations SET status='checked_in', checked_in_at=now(), updated_at=now() WHERE id=$1 AND status='going' RETURNING id`, [reg.id]);
    if (!row) throw fail(409, reg.status === 'checked_in' ? 'Already checked in.' : 'Only guests who are going can be checked in.');
    await q('UPDATE event_tickets SET used_at=now(), used_by=$2 WHERE registration_id=$1', [reg.id, actor]);
    return { status: 'checked_in' };
  }

  /* ---- managing ---- */
  async function manage(uid, slug, { query = '', page = 1, filter = '', guestsOnly = false } = {}) {
    const { e, role } = await need(slug, uid, 'seeNames');
    const full = can(role, 'seeFullList', e);
    const answers = can(role, 'seeAnswers', e);
    const removing = can(role, 'removeGuest', e) && e.host_user_id === uid && e.status === 'live' && new Date(e.ends_at) > now();
    const search = cleanLine(query, 40).toLowerCase();
    const requestedPage = Math.max(1, Math.min(10000, Number.parseInt(page, 10) || 1));
    const pageSize = full ? 25 : 8;
    const allowed = full ? (Object.hasOwn(AUDIENCES, filter) ? AUDIENCES[filter] :
      filter === 'checked_in' || filter === 'declined' ? [filter] : null) : AUDIENCES.going;
    let guests = [], total = 0, guestPage = 1;
    if (full || search.length >= 2) {
      const from = `FROM event_registrations r LEFT JOIN user_profile p ON p.user_id=r.user_id
        WHERE r.event_id=$1 AND r.status <> 'cancelled'
          AND ($2::text[] IS NULL OR r.status=ANY($2))
          AND ($3='' OR strpos(lower(coalesce(nullif(p.display_name,''),'A Ledgerline member')), $3) > 0)`;
      const args = [e.id, allowed, search];
      total = (await one('SELECT count(*)::int AS total ' + from, args)).total;
      guestPage = full ? Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize))) : 1;
      const rows = await q(`SELECT r.id, r.status, r.created_at, r.checked_in_at, r.updated_at,
          coalesce(nullif(p.display_name,''),'A Ledgerline member') AS name ${answers ? ', r.answers' : ''}
          ${removing ? `, (r.status IN ('going','checked_in') AND (r.user_id=(SELECT host_user_id FROM events WHERE id=r.event_id) OR NOT EXISTS (
            SELECT 1 FROM event_roles team WHERE team.event_id=r.event_id AND team.user_id=r.user_id
          ))) AS can_remove` : ''}
        ${from} ORDER BY r.created_at, r.id LIMIT $4 OFFSET $5`, [...args, pageSize, (guestPage - 1) * pageSize]);
      guests = rows.map((r) => ({ id: r.id, name: r.name, status: r.status, at: iso(r.created_at), checkedInAt: iso(r.checked_in_at), ...(r.can_remove === true ? { canRemove: true, ...(r.status === 'going' ? { registrationUpdatedAt: iso(r.updated_at) } : {}) } : {}), ...(answers ? { answers: r.answers } : {}) }));
    }
    const guestList = { guests, fullList: full, guestPage, guestPageSize: pageSize, ...(full ? { guestTotal: total } : {}) };
    if (guestsOnly) return guestList;
    const c = await counts(e.id);
    const team = await q('SELECT user_id, role FROM event_roles WHERE event_id=$1 ORDER BY role=\'host\' DESC, created_at', [e.id]);
    const tn = await names(team.map((t) => t.user_id));
    const out = { event: shapeEvent(e, { role }), role, counts: c, ...guestList,
      permissions: Object.fromEntries(Object.keys({ seeAnswers: 1, seeFullList: 1, removeGuest: 1, decide: 1, scan: 1, edit: 1, message: 1, invite: 1, changeRoles: 1, setPermissions: 1, cancel: 1, delete: 1 }).map((a) => [a, can(role, a, e)])) };
    out.googleMeet = await googleMeetInfo(e, uid, role);
    if (can(role, 'edit', e)) {
      out.form = await q('SELECT id, type, label, options, required FROM event_form_fields WHERE event_id=$1 ORDER BY position', [e.id]);
      out.club = e.host_club_id ? await one('SELECT id::text AS id, name FROM clubs WHERE id=$1', [e.host_club_id]) : null;
    }
    { const d = await detailsOf(e.id); out.details = { agenda: d.agenda, resources: d.resources, recap: d.recap, recapAt: iso(d.recap_at) }; }
    if (can(role, 'message', e)) {
      out.messages = (await q('SELECT id, sender_id, audience, body, recipients, created_at FROM event_messages WHERE event_id=$1 ORDER BY created_at DESC, id DESC LIMIT 50', [e.id]))
        .map((m) => ({ id: m.id, sender: tn.get(m.sender_id) ?? 'Former team member', audience: m.audience, body: m.body, recipients: m.recipients, at: iso(m.created_at) }));
    }
    if (role === 'host' || role === 'co_host') {
      out.team = team.map((t) => ({ userId: t.user_id, name: tn.get(t.user_id), role: t.role }));
      out.switches = { cohostCanInvite: e.cohost_can_invite, cohostCanCancel: e.cohost_can_cancel, staffSeeList: e.staff_see_list };
      out.insights = await insights(e, out.form ?? await q('SELECT id, type, label, options, required FROM event_form_fields WHERE event_id=$1 ORDER BY position', [e.id]));
      out.feedback = await feedbackSummary(e);
      out.perDay = await q(`SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS day, count(*)::int AS n FROM event_registrations WHERE event_id=$1 AND created_at > now()-interval '10 days' GROUP BY 1 ORDER BY 1`, [e.id]);
    }
    return out;
  }

  async function setRole(actor, slug, { userId, email, role: target }) {
    const { e, role } = await need(slug, actor, 'invite', { lock: true });
    if (!['co_host', 'checkin'].includes(target)) throw fail(400, 'Choose co-host or check-in staff.');
    const uid = userId ?? (email ? await lookupUid(String(email).trim().toLowerCase()) : null);
    if (!uid) throw fail(404, 'No Ledgerline account uses that email.');
    const have = await roleOf(e.id, uid);
    if (have === 'host') throw fail(409, 'The host already runs this event.');
    if (have && !can(role, 'changeRoles', e)) throw fail(403, 'Only the host can change a role.');
    await q(`INSERT INTO event_roles (event_id, user_id, role, added_by) VALUES ($1,$2,$3,$4) ON CONFLICT (event_id,user_id) DO UPDATE SET role=EXCLUDED.role`, [e.id, uid, target, actor]);
    ping(uid, 'event_hosting', target === 'co_host' ? 'You were added as a co-host' : 'You were added to the check-in team', e.title, e);
    return { ok: true };
  }
  async function removeRole(actor, slug, userId) {
    const { e } = await need(slug, actor, 'changeRoles', { lock: true });
    const row = await one(`DELETE FROM event_roles WHERE event_id=$1 AND user_id=$2 AND role <> 'host' RETURNING user_id`, [e.id, userId]);
    if (!row) throw fail(404, 'That person is not on the team.');
    return { ok: true };
  }
  async function setSwitches(actor, slug, input) {
    const { e } = await need(slug, actor, 'setPermissions', { lock: true });
    const pick = (k, cur) => (typeof input?.[k] === 'boolean' ? input[k] : cur);
    await q(`UPDATE events SET cohost_can_invite=$2, cohost_can_cancel=$3, staff_see_list=$4, updated_at=now() WHERE id=$1`, [e.id, pick('cohostCanInvite', e.cohost_can_invite), pick('cohostCanCancel', e.cohost_can_cancel), pick('staffSeeList', e.staff_see_list)]);
    return { ok: true };
  }

  async function replaceForm(eventId, clean) {
    const current = await q('SELECT position, type, label, options, required FROM event_form_fields WHERE event_id=$1 ORDER BY position', [eventId]);
    if (JSON.stringify(current) === JSON.stringify(clean)) return;
    await q('DELETE FROM event_form_fields WHERE event_id=$1', [eventId]); // answers already given keep their own copy
    for (const f of clean) await q('INSERT INTO event_form_fields (event_id, position, type, label, options, required) VALUES ($1,$2,$3,$4,$5::jsonb,$6)', [eventId, f.position, f.type, f.label, JSON.stringify(f.options), f.required]);
  }

  async function saveForm(actor, slug, fields) {
    const { e } = await need(slug, actor, 'edit', { lock: true });
    await replaceForm(e.id, cleanFormFields(fields));
    return { ok: true };
  }

  async function message(actor, slug, { audience = 'going', body }) {
    const { e } = await need(slug, actor, 'message');
    if (!Object.hasOwn(AUDIENCES, audience)) throw fail(400, 'Choose who gets the message.');
    const text = cleanText(body, 301);
    if (!text) throw fail(400, 'Write a message first.');
    if (text.length > 300) throw fail(422, 'Keep the message to 300 characters so guests receive all of it.');
    if (!allowedText('event_messages', text)) throw fail(422, 'Event messages cover logistics only: time, place, what to bring. No trade calls, signals or results.');
    const statuses = AUDIENCES[audience];
    const to = await q('SELECT user_id FROM event_registrations WHERE event_id=$1 AND status = ANY($2::text[])', [e.id, statuses]);
    if (!to.length) throw fail(409, 'There are no guests in this group. Choose another group.');
    const row = await one('INSERT INTO event_messages (event_id, sender_id, audience, body, recipients) VALUES ($1,$2,$3,$4,$5) RETURNING id', [e.id, actor, audience, text, to.length]);
    for (const r of to) ping(r.user_id, 'event_messages', 'New message from the event team', text, e, 'msg:' + row.id + ':' + r.user_id);
    return { sent: to.length };
  }

  /* ---- creating and editing ---- */
  const fieldError = (key, message, status = 400) => fail(status, message, { problems: { [key]: message } });
  const clubRequired = () => fieldError('visibility', 'Club-only events need a club as the host.');
  function fieldsFrom(input, current = null) {
    const text = (k, max, dflt) => (input[k] === undefined ? (current?.[k] ?? dflt) : cleanLine(input[k], max));
    const format = input.format ?? current?.format ?? 'in_person';
    if (!['in_person', 'online'].includes(format)) throw fieldError('format', 'Choose in person or online.');
    const title = text('title', 120, '');
    if (!title) throw fieldError('title', 'Give the event a name.');
    const visibility = input.visibility ?? current?.visibility ?? 'public';
    if (!VISIBILITY.includes(visibility)) throw fieldError('visibility', 'Choose who can see this event.');
    const cover = input.cover ?? current?.cover ?? 'minimal';
    if (!COVERS.includes(cover)) throw fieldError('cover', 'Pick one of the themes.');
    const starts = new Date(input.startsAt ?? current?.starts_at), ends = new Date(input.endsAt ?? current?.ends_at);
    if ((!input.startsAt && !current) || Number.isNaN(+starts)) throw fieldError('startsAt', 'Enter a start date and time.');
    if ((!input.endsAt && !current) || Number.isNaN(+ends)) throw fieldError('endsAt', 'Enter an end date and time.');
    if (ends <= starts) throw fieldError('endsAt', 'End time must be after the start.');
    if (ends - starts > 14 * 864e5) throw fieldError('endsAt', 'An event can run for up to 14 days.');
    const tz = cleanLine(input.tz ?? current?.tz ?? 'UTC', 64);
    try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { throw fieldError('startsAt', 'Unknown time zone.'); }
    let city = null, country = null, lat = null, lon = null;
    if (format === 'in_person') {
      const c = cityByKey(input.cityKey) ?? (current?.city && input.cityKey === undefined ? { name: current.city, country: current.country, lat: Number(current.lat), lon: Number(current.lon) } : null);
      if (!c) throw fieldError('cityKey', 'Pick a city from the list.');
      ({ name: city, country, lat, lon } = c);
    }
    const capacity = input.capacity === undefined ? current?.capacity ?? null : (input.capacity === null ? null : Number(input.capacity));
    if (capacity !== null && !(Number.isInteger(capacity) && capacity >= 1 && capacity <= 10000)) throw fieldError('capacity', 'Enter a whole number from 1 to 10,000.');
    const flag = (k, col, d) => (typeof input[k] === 'boolean' ? input[k] : current?.[col] ?? d);
    const meeting = format === 'online' ? cleanLine(input.meetingUrl ?? current?.meeting_url_private ?? '', 500) : '';
    if (meeting && !/^https:\/\/[^\s]{3,}$/i.test(meeting)) throw fieldError('meetingUrl', 'The meeting link must start with https://.');
    const venue = format === 'in_person' ? (input.venue === undefined ? current?.venue_private ?? '' : cleanLine(input.venue, 300)) : '';
    const venuePublic = format === 'in_person' && visibility === 'public' && flag('venuePublic', 'venue_public', false);
    let venuePin = null;
    if (format === 'in_person') {
      if (input.venuePin === undefined) {
        // Preserve an existing pin on old clients unless the venue or city was changed.
        if (venue === current?.venue_private && city === current?.city && country === current?.country) venuePin = storedVenuePin(current);
      } else if (input.venuePin !== null) {
        venuePin = venueCoordinates(input.venuePin);
        if (!venuePin) throw fieldError('venuePin', 'Choose a valid venue pin.');
      }
    }
    if (venuePublic && !venue && !venuePin) throw fieldError('venue', 'Add a map pin or the address you want to show.');
    return { title, about: input.about === undefined ? current?.about ?? '' : cleanText(input.about, 4000), cover, format, city, country, lat, lon,
      venue, venuePublic, venuePin, meeting,
      starts, ends, tz, capacity, approval: flag('requireApproval', 'require_approval', false), waitlist: flag('waitlist', 'waitlist', true),
      showGuests: flag('showGuests', 'show_guests', false), visibility, hostCalendar: flag('hostCalendar', 'host_calendar', false) };
  }

  async function saveCover(eventId, image) {
    if (image === undefined) return;
    if (image === null) return q('DELETE FROM event_cover_images WHERE event_id=$1', [eventId]);
    return q(`INSERT INTO event_cover_images (event_id, image, thumbnail) VALUES ($1,$2,$3)
      ON CONFLICT (event_id) DO UPDATE SET image=EXCLUDED.image, thumbnail=EXCLUDED.thumbnail`, [eventId, image.image, image.thumbnail]);
  }
  async function create(actor, input, image) {
    const f = fieldsFrom(input);
    let clubId = null;
    if (input.hostClubId) {
      const club = await one('SELECT id FROM clubs WHERE id=$1 AND owner_id=$2', [String(input.hostClubId), actor]);
      if (!club) throw fieldError('hostClubId', 'You can host as a club only when you own it.', 403);
      clubId = club.id;
    }
    if (f.visibility === 'club' && !clubId) throw clubRequired();
    const fields = input.form === undefined ? [] : cleanFormFields(input.form);
    const rep = input.repeat ?? null;
    if (rep !== null && (typeof rep !== 'object' || !['week', 'month'].includes(rep.every) || !Number.isInteger(rep.count) || rep.count < 2 || rep.count > 12)) throw fieldError('repeat', 'Choose weekly or monthly, repeated 2 to 12 times.');
    const slugs = [], ids = [];
    for (let i = 0; i < (rep ? rep.count : 1); i++) {
      const g = rep && i ? { ...f, starts: shiftLocal(f.starts, f.tz, i, rep.every), ends: shiftLocal(f.ends, f.tz, i, rep.every) } : f;
      let row;
      for (let attempt = 0; attempt < 5 && !row; attempt++) {
        row = await one(`INSERT INTO events (slug, host_user_id, host_club_id, title, about, cover, format, city, country, lat, lon, venue_private, meeting_url_private,
            starts_at, ends_at, tz, capacity, require_approval, waitlist, show_guests, visibility, host_calendar, venue_public, cover_image_version, venue_lat, venue_lon)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26) ON CONFLICT (slug) DO NOTHING RETURNING *`,
        [slugify(g.title, attempt === 0 && !i ? '' : randomSuffix()), actor, clubId, g.title, g.about, g.cover, g.format, g.city, g.country, g.lat, g.lon, g.venue, g.meeting, g.starts, g.ends, g.tz, g.capacity, g.approval, g.waitlist, g.showGuests, g.visibility, g.hostCalendar, g.venuePublic, image ? randomUUID() : null, g.venuePin?.lat ?? null, g.venuePin?.lon ?? null]);
      }
      if (!row) throw fail(503, 'Could not create the event. Try again.');
      await saveCover(row.id, image);
      await q(`INSERT INTO event_roles (event_id, user_id, role) VALUES ($1,$2,'host')`, [row.id, actor]);
      for (const x of fields) await q('INSERT INTO event_form_fields (event_id, position, type, label, options, required) VALUES ($1,$2,$3,$4,$5::jsonb,$6)', [row.id, x.position, x.type, x.label, JSON.stringify(x.options), x.required]);
      if (g.hostCalendar) later(async (d) => d.calendar?.syncHost?.(actor, row));
      await saveDetails(row.id, input);
      slugs.push(row.slug);
      ids.push(row.id);
    }
    if (ids.length > 1) { const sid = randomUUID(); await safely(async () => { for (const id of ids) await q('INSERT INTO event_series (event_id, series_id) VALUES ($1,$2)', [id, sid]); return true; }); }
    return { slug: slugs[0], slugs, count: slugs.length };
  }

  async function update(actor, slug, input, image) {
    const { e, role } = await need(slug, actor, 'edit', { lock: true });
    if (e.status === 'cancelled') throw fail(409, 'A cancelled event cannot be edited.');
    const f = fieldsFrom(input, e);
    // The event editor must honor the same host-only policy as the meeting panel.
    if ((role !== 'host' || e.host_user_id !== actor) && f.meeting !== (e.meeting_url_private ?? '')) {
      throw fail(403, 'Only the host can change the online meeting link.');
    }
    if (f.visibility === 'club' && !e.host_club_id) throw clubRequired();
    const row = await one(`UPDATE events SET title=$2, about=$3, cover=$4, format=$5, city=$6, country=$7, lat=$8, lon=$9, venue_private=$10, meeting_url_private=$11, starts_at=$12, ends_at=$13, tz=$14,
        capacity=$15, require_approval=$16, waitlist=$17, show_guests=$18, visibility=$19, host_calendar=$20, venue_public=$21, cover_image_version=$22, venue_lat=$23, venue_lon=$24, updated_at=now() WHERE id=$1 RETURNING *`,
    [e.id, f.title, f.about, f.cover, f.format, f.city, f.country, f.lat, f.lon, f.venue, f.meeting, f.starts, f.ends, f.tz, f.capacity, f.approval, f.waitlist, f.showGuests, f.visibility, f.hostCalendar, f.venuePublic, image === undefined ? e.cover_image_version : image ? randomUUID() : null, f.venuePin?.lat ?? null, f.venuePin?.lon ?? null]);
    await saveCover(e.id, image);
    await saveDetails(e.id, input);
    if (input.form !== undefined) await replaceForm(e.id, cleanFormFields(input.form));
    const changed = +new Date(e.starts_at) !== +f.starts || +new Date(e.ends_at) !== +f.ends || e.venue_private !== f.venue || e.meeting_url_private !== f.meeting || e.city !== f.city || JSON.stringify(storedVenuePin(e)) !== JSON.stringify(f.venuePin);
    await promote(row);
    if (changed) {
      for (const r of await q(`SELECT * FROM event_registrations WHERE event_id=$1 AND status IN ('going','checked_in','offered','pending','waitlisted')`, [e.id])) {
        ping(r.user_id, 'event_updates', 'Event details changed', `${row.title}: see the latest time and location on the event page.`, row, 'chg:' + r.id + ':' + +new Date(row.updated_at));
        if (r.google_event_id) later(async (d) => d.calendar?.sync?.(r.user_id, row, r));
      }
    }
    return { slug: row.slug };
  }

  async function cancelEvent(actor, slug) {
    const { e } = await need(slug, actor, 'cancel', { lock: true });
    await q(`UPDATE events SET status='cancelled', updated_at=now() WHERE id=$1`, [e.id]);
    if (e.host_google_event_id) later(async (d) => d.calendar?.remove?.(e.host_user_id, e.host_google_event_id));
    for (const r of await q(`SELECT * FROM event_registrations WHERE event_id=$1 AND status IN ('going','checked_in','offered','pending','waitlisted')`, [e.id])) {
      ping(r.user_id, 'event_updates', 'Event cancelled', e.title + ' was cancelled by the host.', e, 'cancel:' + r.id);
      if (r.google_event_id) later(async (d) => d.calendar?.remove?.(r.user_id, r.google_event_id));
    }
    return { status: 'cancelled' };
  }

  async function deleteEvent(actor, slug) {
    const { e } = await need(slug, actor, 'delete', { lock: true });
    // Existing FKs cascade to tickets, registrations, team, forms, messages and covers.
    // Capture synced calendar IDs before cascading (including old registrations left behind).
    const synced = await q(`SELECT user_id, google_event_id FROM event_registrations WHERE event_id=$1 FOR UPDATE`, [e.id]);
    if (e.host_google_event_id) synced.push({ user_id: e.host_user_id, google_event_id: e.host_google_event_id });
    await q('DELETE FROM events WHERE id=$1', [e.id]);
    await q(`DELETE FROM notifications WHERE target_url=$1 AND kind IN ('event_updates','event_reminders','event_messages','event_hosting')`, ['/e/' + e.slug]);
    for (const row of synced) if (row.google_event_id) later(async (d) => d.calendar?.remove?.(row.user_id, row.google_event_id));
    return { status: 'deleted' };
  }

  /** Every guest with their answers, as CSV text. Only people who may read answers can ask. A cell that starts like a formula is quoted so a spreadsheet never runs it. */
  async function exportGuests(uid, slug) {
    const { e } = await need(slug, uid, 'seeAnswers');
    const rows = await q(`SELECT r.status, r.created_at, r.answers, coalesce(nullif(p.display_name,''),'A Ledgerline member') AS name
      FROM event_registrations r LEFT JOIN user_profile p ON p.user_id=r.user_id
      WHERE r.event_id=$1 AND r.status NOT IN ('cancelled','declined') ORDER BY r.created_at, r.id LIMIT 5000`, [e.id]);
    const labels = [...new Set(rows.flatMap((r) => (r.answers ?? []).map((a) => a.label)))];
    const cell = (v) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replaceAll('"', '""') + '"'; };
    const lines = [['Name', 'Status', 'Registered', ...labels], ...rows.map((r) => [r.name, r.status, iso(r.created_at), ...labels.map((l) => { const a = (r.answers ?? []).find((x) => x.label === l); return a?.value === true ? 'Yes' : a?.value === false ? 'No' : a?.value ?? ''; })])];
    return { filename: `${e.slug}-guests.csv`, text: lines.map((l) => l.map(cell).join(',')).join('\r\n') };
  }

  async function ics(uid, slug) {
    const e = await load(slug);
    const role = await roleOf(e.id, uid), reg = await regOf(e.id, uid);
    const attending = reg && ['going', 'checked_in'].includes(reg.status);
    if (!attending && !role) throw fail(403, 'Register first, then add it to your calendar.');
    const url = new URL('/e/' + e.slug, origin).href;
    return { filename: e.slug + '.ics', text: icsFor(e, { where: e.format === 'online' ? e.meeting_url_private : [e.venue_private, e.city].filter(Boolean).join(', '), url }) };
  }

  /** The exact venue pin, only for someone who may already see it (team, confirmed guest, or an opted-in public venue). */
  async function routePlan(uid, slug) {
    const e = await load(slug);
    const role = await roleOf(e.id, uid), reg = await regOf(e.id, uid);
    if (!await canSee(e, uid, role, reg)) throw fail(404, 'This event was not found.');
    const pin = shapeEvent(e, { role, status: reg?.status }).venuePin;
    if (!pin) throw fail(404, 'This event has no exact venue to route to.');
    return { pin, startsAt: e.starts_at };
  }
  const routeTarget = async (uid, slug) => (await routePlan(uid, slug)).pin;
  /** Venues the person may route to, for a batch of events. Anything they cannot see is silently left out. */
  async function routeTargets(uid, slugs) {
    const out = [];
    for (const slug of [...new Set(Array.isArray(slugs) ? slugs : [])].slice(0, 20)) {
      if (typeof slug !== 'string') continue;
      try { out.push({ slug, pin: await routeTarget(uid, slug) }); } catch { /* not visible, online, or no exact venue */ }
    }
    return out;
  }

  return { effects, routeTarget, routePlan, routeTargets, report, setMeetingLink, prepareGoogleMeet, finishGoogleMeet, syncMine, discover, coverImage, ownedClubs, mine, view, myTicketStatus, register, confirmOffer, cancelMine, removeGuest, decide, scan, checkin, manage, exportGuests, setRole, removeRole, setSwitches, saveForm, message, setSaved, setFollow, feedback, postRecap, clubEvents, create, update, cancelEvent, deleteEvent, ics, load, roleOf, promote, names, ticketFor };
}

/** Reminders a day and an hour before. Each person gets each one once because notify() de-duplicates on the key. */
export async function sendEventReminders(pool, notify, now = new Date()) {
  const { rows } = await pool.query(`SELECT r.id, r.user_id, e.id AS event_id, e.slug, e.title, e.starts_at, e.tz FROM event_registrations r JOIN events e ON e.id=r.event_id
    WHERE r.status='going' AND e.status='live' AND e.starts_at > $1 AND e.starts_at <= $1::timestamptz + interval '24 hours' LIMIT 1000`, [now]);
  for (const r of rows) {
    const hours = (new Date(r.starts_at) - now) / 36e5;
    const soon = hours <= 1;
    const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: r.tz }).format(new Date(r.starts_at));
    await notify(r.user_id, 'event_reminders', { title: soon ? `${r.title} starts within the hour` : `${r.title} is tomorrow`, body: 'Starts at ' + time + '. Have your ticket ready.', target: '/e/' + r.slug, eventId: r.event_id, dedupe: (soon ? 'evt-hour:' : 'evt-day:') + r.id });
  }
  return rows.length;
}
export { pinFor } from './events-core.js';
