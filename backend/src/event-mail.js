/* The three event emails, as HTML and plain text, with schema.org JSON-LD so Gmail can show its event card.
   The QR holds only the ticket link token, never a name or an email. Reminders and host messages are separate (notifications). */
import QRCode from 'qrcode';
import { layout, button } from './email-layout.js';
import { ticketToken, ticketUrl } from './events-core.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const SANS = "'Schibsted Grotesk',Arial,sans-serif";

export const COPY = {
  confirmed: { subject: (e) => `You are confirmed for ${e.title}`, lead: 'You’ve got a spot at', ticket: true, noteTitle: 'Confirmed.', note: 'You are registered. We will remind you a day and an hour before.' },
  requested: { subject: (e) => `Request received for ${e.title}`, lead: 'Your request is with the host', ticket: false, noteTitle: 'Pending.', note: 'The host usually replies within a day. You will get another email either way.' },
  approved: { subject: (e) => `Registration approved for ${e.title}`, lead: 'You’ve got a spot at', ticket: true, noteTitle: 'Approved.', note: 'The host approved your request. Your ticket and the exact venue are below.' },
};

const fmt = (d, tz, opts) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...opts }).format(new Date(d));

/** Builds { subject, text, html, attachments } for one guest. `ticket` is { token, code } for confirmed and approved mail. */
export async function renderEventMail(kind, e, { origin, ticket = null, name = '' }) {
  const c = COPY[kind];
  const page = new URL('/e/' + e.slug, origin).href;
  const settings = new URL('/notifications', origin).href;
  const date = fmt(e.starts_at, e.tz, { dateStyle: 'full' });
  const time = fmt(e.starts_at, e.tz, { hour: 'numeric', minute: '2-digit' }) + ' to ' + fmt(e.ends_at, e.tz, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const online = e.format === 'online';
  const meeting = online && c.ticket ? e.meeting_url_private || '' : '';
  const where = online ? 'Online' : c.ticket ? [e.venue_private, e.city].filter(Boolean).join(', ') : (e.city ?? '');
  const whereSub = online
    ? (c.ticket ? meeting ? '' : 'The meeting link will appear on the event page when the host adds it.' : 'The meeting link will be visible once your registration is confirmed.')
    : c.ticket ? '' : 'The exact venue is shared once the host approves you.';
  const note = online && kind === 'approved' ? 'The host approved your request. Open the event page for the meeting and calendar details.' : c.note;
  const attachments = [];
  let qrBlock = '', ticketLine = '';
  if (c.ticket && ticket && !online) {
    const url = ticketUrl(origin, e.slug, ticket.token);
    attachments.push({ filename: 'ticket.png', cid: 'ticket-qr', content: await QRCode.toBuffer(url, { margin: 1, width: 264, errorCorrectionLevel: 'M' }), contentType: 'image/png' });
    qrBlock = `<table role="presentation" width="100%" style="background:#f6f7fb;border-radius:16px;margin:18px 0"><tr><td style="padding:18px;width:150px"><img src="cid:ticket-qr" width="132" height="132" alt="Ticket code" style="display:block;background:#fff;padding:8px;border-radius:12px"></td>
      <td style="padding:18px;font:500 13px/1.5 ${SANS};color:#5b6180"><b style="font:800 15px ${SANS};color:#14172b">Show this at the door</b><br>It works once. The code holds no name or email.<br>Code if the camera fails: <b>${esc(ticket.code)}</b><br>
      <a href="${esc(new URL('/e/' + e.slug, origin).href)}" style="color:#2a4fb8">Add to Google Calendar</a> · <a href="${esc(page)}" style="color:#2a4fb8">.ics for Apple and Outlook</a></td></tr></table>`;
    ticketLine = `Ticket code: ${ticket.code}`;
  }
  const jsonld = {
    '@context': 'https://schema.org', '@type': 'Event', name: e.title, startDate: new Date(e.starts_at).toISOString(), endDate: new Date(e.ends_at).toISOString(),
    eventStatus: 'https://schema.org/EventScheduled', eventAttendanceMode: e.format === 'online' ? 'https://schema.org/OnlineEventAttendanceMode' : 'https://schema.org/OfflineEventAttendanceMode',
    location: e.format === 'online' ? { '@type': 'VirtualLocation', url: meeting || page } : { '@type': 'Place', name: c.ticket ? (e.venue_private || e.city) : e.city, address: e.city },
    url: page,
  };
  const reservation = c.ticket ? { '@context': 'http://schema.org', '@type': 'EventReservation', reservationNumber: !online ? ticket?.code ?? '' : '', reservationStatus: 'http://schema.org/Confirmed', underName: { '@type': 'Person', name: name || 'Guest' }, reservationFor: jsonld, url: page } : null;
  const body = `<p style="margin:0 0 4px;font:600 22px ${SANS};color:#7b809c">${esc(c.lead)}</p><p style="margin:0 0 18px;font:800 28px/1.15 ${SANS};letter-spacing:-.03em">${esc(e.title)}</p>
    <p style="margin:0 0 4px;font:800 16px ${SANS}">${esc(date)}</p><p style="margin:0 0 14px;font:500 14px ${SANS};color:#5b6180">${esc(time)}</p>
    <p style="margin:0 0 4px;font:800 16px ${SANS}">${esc(where)}</p>${whereSub ? `<p style="margin:0 0 14px;font:500 14px ${SANS};color:#5b6180">${esc(whereSub)}</p>` : ''}
    ${button('Event page', page)}${meeting ? button('Join meeting', meeting) : ''}${qrBlock}
    <p style="margin:18px 0 0;padding:14px 16px;background:#f6f7fb;border-radius:14px;font:500 14px/1.6 ${SANS};color:#3a3f5e"><b>${esc(c.noteTitle)}</b> ${esc(c.note)}</p>
    <p style="margin:18px 0 0;font:500 13px/1.6 ${SANS};color:#7b809c">No longer able to attend? <a href="${esc(page)}" style="color:#2a4fb8">Cancel your registration</a>. Ledgerline events are about process only, with no trade signals. <a href="${esc(settings)}" style="color:#7b809c">Manage event notifications</a></p>
    <script type="application/ld+json">${JSON.stringify(reservation ?? jsonld).replace(/</g, '\\u003c')}</script>`;
  const html = layout({ preheader: `${c.noteTitle} ${note}`, title: c.subject(e), body, origin, reason: 'You are getting this because you registered for an event on Ledgerline. Confirmation and approval emails are always sent.' });
  const text = [c.subject(e), '', `${date}, ${time}`, where, whereSub, '', note, meeting ? `Join meeting: ${meeting}` : '', ticketLine, '', `Event page: ${page}`, `Cancel or change: ${page}`, `Notification settings: ${settings}`, 'Events are about process only, with no trade signals.'].filter((l) => l !== undefined).join('\n');
  return { subject: c.subject(e), text, html, attachments };
}

/** The sender used by the server. `send(message)` is injected so tests need no mail server. */
export function createEventMailer({ pool, send, auth, origin, env = process.env }) {
  return async function mailEvent(uid, kind, e) {
    if (!send) return;
    const user = await auth.getUser(uid).catch(() => null);
    if (!user?.email) return;
    let ticket = null;
    if (COPY[kind].ticket) {
      const { rows: [t] } = await pool.query(`SELECT t.* FROM event_tickets t JOIN event_registrations r ON r.id=t.registration_id WHERE r.event_id=$1 AND r.user_id=$2`, [e.id, uid]);
      if (t) ticket = { token: ticketToken(t, env), code: t.short_code };
    }
    const mail = await renderEventMail(kind, e, { origin, ticket, name: user.displayName ?? '' });
    await send({ to: user.email, ...mail });
  };
}
