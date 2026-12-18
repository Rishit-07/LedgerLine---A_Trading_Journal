/* Events, the parts that need no database: who may do what, the registration form, tickets, calendar files and
   what a viewer is allowed to see. The API in events.js calls these, so the rules live in one place. */
import { createHash, randomBytes } from 'node:crypto';
import { encryptField, decryptField } from './field-crypto.js';

export const ROLES = ['host', 'co_host', 'checkin'];
/** Every action the API checks. A cell is true, false, or the name of a switch the host can flip. */
export const MATRIX = {
  seeNames:        { host: true, co_host: true, checkin: true },
  seeAnswers:      { host: true, co_host: true, checkin: false },
  seeFullList:     { host: true, co_host: true, checkin: 'staff_see_list' },
  removeGuest:     { host: true, co_host: false, checkin: false },
  decide:          { host: true, co_host: true, checkin: false },
  scan:            { host: true, co_host: true, checkin: true },
  edit:            { host: true, co_host: true, checkin: false },
  message:         { host: true, co_host: true, checkin: false },
  invite:          { host: true, co_host: 'cohost_can_invite', checkin: false },
  changeRoles:     { host: true, co_host: false, checkin: false },
  setPermissions:  { host: true, co_host: false, checkin: false },
  cancel:          { host: true, co_host: 'cohost_can_cancel', checkin: false },
  delete:          { host: true, co_host: false, checkin: false },
};
/** `role` is 'host' | 'co_host' | 'checkin' | null; `event` carries the three host switches. */
export function can(role, action, event = {}) {
  const cell = MATRIX[action]?.[role];
  if (typeof cell === 'string') return event[cell] === true;
  return cell === true;
}

const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
export const cleanText = clean;
export const cleanLine = (value, max) => clean(value, max).replace(/\s*\n+\s*/g, ' ');

export function slugify(title, suffix = '') {
  const base = String(title ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return ((base.length >= 3 ? base : base ? 'event-' + base : 'event') + (suffix ? '-' + suffix : '')).slice(0, 80);
}
export const randomSuffix = () => randomBytes(3).toString('hex');

/* ---- Registration form ---- */
export const FIELD_TYPES = ['short', 'long', 'choice', 'checkbox', 'link'];
const LIMITS = { short: 200, long: 1500, link: 300, choice: 100, checkbox: 5 };
function formProblem(position, key, message) {
  return Object.assign(new Error(message), { status: 400, problems: { [`q${position}-${key}`]: message } });
}
export function cleanFormFields(input) {
  if (!Array.isArray(input) || input.length > 12) throw Object.assign(new Error('A form can have up to 12 questions.'), { status: 400 });
  return input.map((raw, position) => {
    const type = raw?.type;
    const label = cleanLine(raw?.label, 200);
    if (!FIELD_TYPES.includes(type) || !label) throw formProblem(position, 'label', 'Enter a question.');
    let options = [];
    if (type === 'choice') {
      options = [...new Set((Array.isArray(raw.options) ? raw.options : []).map((o) => cleanLine(o, 80)).filter(Boolean))].slice(0, 8);
      if (options.length < 2) throw formProblem(position, 'options', 'Enter at least two different options.');
    }
    return { position, type, label, options, required: raw.required === true };
  });
}

/** Checks answers against the event's current questions. Returns the snapshot to store: id, label, type and value. */
export function validateAnswers(fields, given) {
  const byId = given && typeof given === 'object' && !Array.isArray(given) ? given : {};
  const problems = {};
  const snapshot = [];
  for (const f of fields) {
    const raw = byId[f.id];
    let value;
    if (f.type === 'checkbox') value = raw === true;
    else if (f.type === 'choice') value = typeof raw === 'string' && f.options.includes(raw) ? raw : '';
    else if (f.type === 'link') {
      value = cleanLine(raw, LIMITS.link);
      if (value && !/^https?:\/\/[^\s]{3,}$/i.test(value)) { problems[f.id] = 'Enter a link that starts with http:// or https://.'; continue; }
    } else value = f.type === 'long' ? clean(raw, LIMITS.long) : cleanLine(raw, LIMITS.short);
    const empty = f.type === 'checkbox' ? value !== true : value === '';
    if (f.required && empty) { problems[f.id] = f.type === 'checkbox' ? 'Tick this to continue.' : 'This one is required.'; continue; }
    snapshot.push({ id: f.id, label: f.label, type: f.type, value });
  }
  return { ok: Object.keys(problems).length === 0, problems, answers: snapshot };
}

/* ---- Tickets ---- */
export const hashToken = (token) => createHash('sha256').update(String(token), 'utf8').digest();
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newTicket(env = process.env) {
  const token = randomBytes(16).toString('base64url'); // 128 bits, 22 characters
  const hash = hashToken(token);
  let code = '';
  for (let i = 0; i < 6; i++) code += CROCKFORD[randomBytes(1)[0] % 32];
  return { token, hash, enc: encryptField(token, env), code: 'LL-' + code };
}
export const ticketToken = (row, env = process.env) => decryptField(row.token_enc, env);
export const isToken = (value) => /^[A-Za-z0-9_-]{22}$/.test(String(value ?? ''));
export const normaliseCode = (value) => {
  const raw = String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^LL/, '');
  return /^[0-9A-HJKMNP-TV-Z]{6}$/.test(raw) ? 'LL-' + raw : null;
};
export const ticketUrl = (origin, slug, token) => new URL('/e/' + slug + '/t/' + token, origin).href;

/* ---- Calendar files ---- */
const icsEscape = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsTime = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const fold = (line) => { const out = []; let rest = line; while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); } out.push(rest); return out.join('\r\n'); };
/** An .ics for Apple, Outlook and Google. `where` is the venue or link only a going guest may have. */
export function icsFor(event, { where = '', url = '', now = new Date() } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ledgerline//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + event.id + '@ledgerline.app', 'DTSTAMP:' + icsTime(now), 'DTSTART:' + icsTime(event.starts_at), 'DTEND:' + icsTime(event.ends_at),
    'SUMMARY:' + icsEscape(event.title), 'DESCRIPTION:' + icsEscape((event.about ? event.about.slice(0, 500) + '\n\n' : '') + url),
    ...(where ? ['LOCATION:' + icsEscape(where)] : []), ...(url ? ['URL:' + url] : []),
    'STATUS:' + (event.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(event.title), 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** One public calendar for Google, Outlook and Apple to subscribe to. Only what a link preview already shows: title, time, city and the public page. Never a venue, meeting link or guest. */
export function icsFeed(events, { name = 'Ledgerline events', origin = 'https://ledgerline.app', now = new Date() } = {}) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ledgerline//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsEscape(name), 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  for (const e of events) {
    const url = new URL('/e/' + e.slug, origin).href;
    const place = e.format === 'online' ? 'Online' : [e.city, e.country].filter(Boolean).join(', ');
    lines.push('BEGIN:VEVENT', 'UID:' + e.id + '@ledgerline.app', 'DTSTAMP:' + icsTime(now), 'DTSTART:' + icsTime(e.starts_at), 'DTEND:' + icsTime(e.ends_at),
      'SUMMARY:' + icsEscape(e.title), 'DESCRIPTION:' + icsEscape((e.about ? e.about.slice(0, 300) + '\n\n' : '') + url),
      ...(place ? ['LOCATION:' + icsEscape(place)] : []), 'URL:' + url, 'STATUS:CONFIRMED', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/* ---- What a viewer may see ---- */
const publicEvent = (e) => ({
  id: e.id, slug: e.slug, title: e.title, about: e.about, cover: e.cover, coverImageVersion: e.cover_image_version ?? null, format: e.format, city: e.city, country: e.country,
  startsAt: new Date(e.starts_at).toISOString(), endsAt: new Date(e.ends_at).toISOString(), tz: e.tz,
  capacity: e.capacity, requireApproval: e.require_approval, waitlist: e.waitlist, showGuests: e.show_guests,
  visibility: e.visibility, status: e.status,
});
// Keep outlet coordinates inside the map projection and accept only numeric JSON.
export function venueCoordinates(value) {
  if (!Number.isFinite(value?.lat) || !Number.isFinite(value?.lon) || Math.abs(value.lat) > 85.051128 || Math.abs(value.lon) > 180) return null;
  return { lat: Number(value.lat.toFixed(6)), lon: Number(value.lon.toFixed(6)) };
}
export const storedVenuePin = (e) => e.format === 'in_person' && e.venue_lat != null && e.venue_lon != null
  ? venueCoordinates({ lat: Number(e.venue_lat), lon: Number(e.venue_lon) }) : null;
/** City-level pin, only for an in-person event someone can see in Discover. */
export const pinFor = (e) => e.format === 'in_person' && e.lat != null ? { lat: Number(e.lat), lon: Number(e.lon) } : null;
/** Private venues and all meeting links go to going guests and the team only. */
export function shapeEvent(e, { role = null, status = null } = {}) {
  const team = role !== null;
  const attending = status === 'going' || status === 'checked_in';
  const out = publicEvent(e);
  out.pin = pinFor(e);
  const publicVenue = e.format === 'in_person' && e.visibility === 'public' && e.venue_public === true;
  if (team || attending || publicVenue) {
    out.venue = e.venue_private;
    const exact = storedVenuePin(e);
    if (exact) out.venuePin = exact;
  }
  if (team || publicVenue) out.venuePublic = publicVenue;
  if (team || attending) out.meetingUrl = e.meeting_url_private;
  else out.locked = !publicVenue;
  return out;
}

/** The same local clock time `n` weeks or months later in `tz`, so a 7pm series stays at 7pm across clock changes. A short month keeps its last day. */
export function shiftLocal(date, tz, n, unit) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const wall = (d) => { const o = {}; for (const p of fmt.formatToParts(d)) o[p.type] = Number(p.value); return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second); };
  const start = new Date(date), w = new Date(wall(start));
  let y = w.getUTCFullYear(), m = w.getUTCMonth(), d = w.getUTCDate();
  if (unit === 'month') { m += n; d = Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate()); } else d += 7 * n;
  const target = Date.UTC(y, m, d, w.getUTCHours(), w.getUTCMinutes(), w.getUTCSeconds());
  let guess = target - (wall(start) - +start);
  for (let i = 0; i < 2; i++) guess = target - (wall(new Date(guess)) - guess);
  return new Date(guess);
}
