/* Calendar-backed Google Meet, using only the host's connected primary calendar entry. */
import { createHash } from 'node:crypto';

const digest = (text) => createHash('sha256').update(text).digest('hex');
// Google Calendar custom event IDs use lowercase base32hex characters.
export const hostCalendarEventId = (eventId) => 'ledgerline' + digest(eventId).slice(0, 32);
export const meetDetails = (e) => ({
  title: e.title, about: e.about ?? '', startsAt: new Date(e.starts_at).toISOString(),
  endsAt: new Date(e.ends_at).toISOString(), tz: e.tz,
});
export const sameMeetDetails = (event, expected) => Boolean(expected) && Object.entries(meetDetails(event)).every(([key, value]) => expected[key] === value);
export const meetError = (status, message) => Object.assign(new Error(message), { status });

function googleMeetLink(conference) {
  if (conference?.conferenceSolution?.key?.type !== 'hangoutsMeet') return null;
  const value = conference.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri;
  // Accept only a canonical meeting code on Google's actual Meet origin.
  if (typeof value !== 'string' || !/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(value)) return null;
  return value;
}

export async function requestGoogleMeet({ base, fetchImpl, token, event, origin }) {
  const id = event.host_google_event_id;
  const record = `${base}/${encodeURIComponent(id)}`;
  const writeOptions = '?conferenceDataVersion=1&sendUpdates=none';
  const details = meetDetails(event);
  const fingerprint = digest(JSON.stringify(details));
  const metadata = {
    summary: details.title,
    description: details.about + '\n\n' + new URL('/e/' + event.slug, origin).href,
    start: { dateTime: details.startsAt, timeZone: details.tz },
    end: { dateTime: details.endsAt, timeZone: details.tz },
    extendedProperties: { private: { ledgerlineMeetReviewed: fingerprint } },
  };
  const conferenceRequest = (previous = '') => ({ createRequest: {
    conferenceSolutionKey: { type: 'hangoutsMeet' }, requestId: digest(event.id + ':' + previous),
  } });
  const call = (url, method = 'GET', body, etag) => fetchImpl(url, {
    method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(etag ? { 'If-Match': etag } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(6000),
  });
  const check = async (response) => {
    if (!response.ok) throw meetError(502, 'Google Calendar could not prepare this meeting. Try again, or enter a meeting link manually.');
    return response.json();
  };
  const state = (entry) => {
    const meetingUrl = googleMeetLink(entry?.conferenceData);
    if (meetingUrl) return { status: 'ready', meetingUrl };
    if (entry?.conferenceData?.createRequest?.status?.statusCode === 'pending') return { status: 'pending' };
    throw meetError(502, 'Google Calendar did not return a usable Meet link. Try again, or enter a meeting link manually.');
  };

  const existing = await call(record);
  let entry, created = false;
  if (existing.status === 404) {
    const inserted = await call(base + writeOptions, 'POST', { id, ...metadata, conferenceData: conferenceRequest() });
    if (inserted.status !== 409) {
      entry = await check(inserted);
      created = true;
      return { ...state(entry), created };
    }
    // Another request won; fetch its entry rather than creating a duplicate.
    entry = await check(await call(record));
  } else entry = await check(existing);
  if (entry.status === 'cancelled' || entry.attendees?.length) {
    throw meetError(409, 'This Google Calendar entry was removed or has attendees. Add a meeting link manually to avoid changing it.');
  }

  const conference = entry.conferenceData;
  const request = conference?.createRequest;
  const solution = conference?.conferenceSolution?.key?.type ?? request?.conferenceSolutionKey?.type;
  if (solution && solution !== 'hangoutsMeet') {
    throw meetError(409, 'This Calendar entry already has another conferencing service. Add your meeting link manually.');
  }
  const requested = request?.status?.statusCode;
  const reuse = googleMeetLink(conference) || requested === 'pending';
  if (reuse && entry.extendedProperties?.private?.ledgerlineMeetReviewed === fingerprint) return { ...state(entry), created };
  const patch = {
    ...metadata,
    ...(!reuse ? { conferenceData: conferenceRequest(requested === 'failure' ? request.requestId : '') } : {}),
  };
  const changed = await call(record + writeOptions, 'PATCH', patch, entry.etag);
  if (changed.status === 412) return { status: 'pending', created };
  return { ...state(await check(changed)), created };
}
