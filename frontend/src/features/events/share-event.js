import { eventLink, h, iconButton, say } from './ui.js';

function shareButton(label, payload, copied, fallback) {
  return iconButton('share', label, async () => {
    const data = payload();
    if (navigator.share) {
      try { await navigator.share(data); return; }
      catch (error) { if (error?.name === 'AbortError') return; }
    }
    const content = [data.text, data.url].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(content); say(copied); }
    catch { showCopy(label, content, fallback); }
  }, { 'data-no-icon': '' });
}

export function shareEventButton(event) {
  // Never pass the meeting URL, ticket URL or registration code to a share target.
  return shareButton('Share event page', () => ({ title: event.title, url: eventLink(event.slug) }),
    'Event page link copied.', 'Copy this link so guests can RSVP.');
}

export function shareVenueButton(event, map) {
  // Seeing a private venue as a host or confirmed guest is not permission to
  // publish it. The server only marks a venue public when the host opts in.
  if (event.format !== 'in_person' || event.visibility !== 'public' || event.venuePublic !== true) return null;
  return shareButton('Share venue address', () => ({ title: event.title + ' venue', text: map.address, url: map.directions }),
    'Venue details copied.', 'Copy this address and map link to share the venue.');
}

function showCopy(title, content, hint) {
  const input = h('textarea', { 'aria-label': 'Details to copy', readonly: true, rows: content.includes('\n') ? 4 : 2 });
  input.value = content;
  const close = iconButton('x', 'Close share details', () => dialog.close(), { 'data-no-icon': '' });
  const dialog = h('dialog', { class: 'n-out dash-dialog ev ev-share-dialog', 'aria-label': title },
    h('div', { class: 'ev-picker-header' }, h('h2', { text: title }), close),
    h('p', { class: 'ev-note', text: hint }), input);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog); dialog.showModal(); input.focus(); input.select();
}
