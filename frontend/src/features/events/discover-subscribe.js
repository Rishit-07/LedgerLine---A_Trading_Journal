/* "Add to your calendar" for the public events feed. The feed is a plain .ics address any calendar app can subscribe to. */
import { h, icon, say } from './ui.js';

/** Every way to subscribe to the same feed. `city` limits it to one city. */
export function subscribeLinks(origin, city = null) {
  const url = new URL('/api/event-feed', origin);
  if (city) url.searchParams.set('city', city);
  const https = url.href, webcal = https.replace(/^https?:/, 'webcal:');
  const name = city ? `Ledgerline events in ${city}` : 'Ledgerline events';
  return {
    https, webcal, name,
    google: 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(webcal),
    outlook: 'https://outlook.live.com/calendar/0/addfromweb?url=' + encodeURIComponent(https) + '&name=' + encodeURIComponent(name),
  };
}

export function subscribeButton({ getCity }) {
  const dialog = h('dialog', { class: 'ev-sub-dialog ev-surface', 'aria-labelledby': 'ev-sub-title' });
  const open = h('button', { type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': 'Subscribe to events in your calendar', title: 'Subscribe in your calendar', 'data-no-icon': '' }, icon('cal', 18));
  const paint = () => {
    const links = subscribeLinks(location.origin, getCity());
    const row = (label, href, target) => h('a', { class: 'btn btn-secondary ev-sub-link', href, ...(target ? { target: '_blank', rel: 'noopener noreferrer' } : {}), 'data-no-icon': '' }, label);
    const copy = h('button', { type: 'button', class: 'ev-text-action', 'data-no-icon': '' }, 'Copy link');
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(links.https); say('Link copied.'); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy link'; }, 1800); }
      catch { copy.textContent = 'Copy not allowed here. Select the link above.'; }
    });
    const close = h('button', { type: 'button', class: 'ev-text-action', 'data-no-icon': '' }, 'Close');
    close.addEventListener('click', () => dialog.close());
    dialog.replaceChildren(
      h('h2', { id: 'ev-sub-title', text: links.name }),
      h('p', { class: 'ev-note', text: 'Add this to your calendar app. New and changed events show up on their own, usually within a few hours.' }),
      h('div', { class: 'ev-sub-links' }, row('Google Calendar', links.google, true), row('Outlook Calendar', links.outlook, true), row('Apple or other calendar', links.webcal, false)),
      h('input', { class: 'ev-sub-url mono', readonly: true, value: links.https, 'aria-label': 'Calendar feed link', onfocus: (e) => e.target.select() }),
      h('div', { class: 'ev-sub-actions' }, copy, close),
      h('p', { class: 'ev-note', text: 'Only public events are included, with the city and a link to the event page. Venues and meeting links stay private.' }));
  };
  open.addEventListener('click', () => { paint(); dialog.showModal(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  return { open, dialog };
}
