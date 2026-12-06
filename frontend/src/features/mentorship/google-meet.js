/* Create a Google Meet link for a session with the mentor's own Google sign-in.
   Uses Google Identity Services in the browser: one short-lived access token for the
   calendar.events scope, kept in memory only. Ledgerline stores no Google token and no secret. */
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const googleMeetReady = () => Boolean(CLIENT_ID);

let loading;
const loadGis = () => loading ??= new Promise((ok, no) => {
  if (window.google?.accounts?.oauth2) return ok();
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = ok; s.onerror = () => { loading = null; no(new Error('Google sign-in could not load. Check your connection and try again.')); };
  document.head.append(s);
});

const token = () => new Promise((ok, no) => {
  const c = window.google.accounts.oauth2.initTokenClient({
    client_id: CLIENT_ID, scope: SCOPE,
    callback: (r) => r.access_token ? ok(r.access_token) : no(new Error(r.error === 'access_denied' ? 'Google access was not granted.' : 'Google sign-in did not finish.')),
    error_callback: (e) => no(new Error(e?.type === 'popup_closed' ? 'The Google window was closed.' : 'Google sign-in did not finish.')),
  });
  c.requestAccessToken({ prompt: '' });
});

/** Returns the Meet URL of a new Calendar event. */
export async function createMeet({ title, startsAt, minutes = 60 }) {
  await loadGis();
  const access = await token();
  const start = new Date(startsAt), end = new Date(start.getTime() + minutes * 60000);
  const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1', {
    method: 'POST', headers: { authorization: 'Bearer ' + access, 'content-type': 'application/json' },
    body: JSON.stringify({ summary: title, start: { dateTime: start.toISOString() }, end: { dateTime: end.toISOString() },
      conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } } }),
  });
  if (!res.ok) throw new Error(res.status === 403 ? 'Google Calendar refused this. Check that the Calendar API is on for the project.' : 'Google could not create the meeting.');
  const ev = await res.json();
  const link = ev.hangoutLink || ev.conferenceData?.entryPoints?.find((p) => p.entryPointType === 'video')?.uri;
  if (!link) throw new Error('Google created the event but returned no Meet link.');
  return link;
}
