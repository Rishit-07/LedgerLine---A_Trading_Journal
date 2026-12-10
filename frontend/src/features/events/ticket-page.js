/* /e/<slug>/t/<token>: what a scanned ticket link shows. The team sees the result and checks the guest in on purpose;
   everyone else goes to the event page. Opening this page never uses the ticket up. */
import { h, icon } from './ui.js';
import { aLink, go } from './parts.js';
import { scanResult } from './motion.js';
import { eventRoute } from './routes.js';

export async function loadTicket(request, path) {
  const { slug, token } = eventRoute(path);
  try { return { slug, token, peek: await request(`/api/events?slug=${encodeURIComponent(slug)}&ticket=${encodeURIComponent(token)}`, 'GET') }; }
  catch (error) { if (error.status === 403 || error.status === 404) return { slug, token, away: true }; throw error; }
}

export function buildTicketPage(root, { data, request }) {
  if (data.away) { go('/e/' + data.slug); return; }
  const kind = { valid: ['Valid', 'valid', 'check'], used: ['Already used', 'used', 'clock'] }[data.peek.result] ?? ['Not on the list', 'none', 'x'];
  const card = h('div', { class: 'ev-result ' + kind[1] }, h('span', { 'data-mark': '' }, icon(kind[2], 26)), h('div', {}, h('b', { text: kind[0] }), data.peek.name ? h('span', { text: data.peek.name }) : null));
  const note = h('p', { class: 'ev-error', role: 'alert', hidden: true });
  const act = h('button', { type: 'button', class: 'btn btn-primary', hidden: data.peek.result !== 'valid', onclick: async () => {
    act.disabled = true;
    try {
      const r = await request('/api/events', 'POST', { action: 'scan', slug: data.slug, token: data.token });
      const next = { valid: ['Checked in', 'valid', 'check'], used: ['Already used', 'used', 'clock'] }[r.result] ?? ['Not on the list', 'none', 'x'];
      card.className = 'ev-result ' + next[1]; card.querySelector('b').textContent = next[0]; card.querySelector('[data-mark]').replaceChildren(icon(next[2], 26)); scanResult(card, r.result === 'valid'); act.hidden = true;
    } catch (e) { note.textContent = e.message; note.hidden = false; act.disabled = false; }
  } }, 'Check in');
  root.replaceChildren(h('div', { class: 'ev-top' }, h('div', {}, h('h1', { text: 'Ticket' }), h('p', { text: 'Checking a ticket does not use it. Press Check in to let the guest in.' }))), h('div', { class: 'ev-scan' }, card, act, note, h('div', { class: 'ev-actions' }, aLink(`/e/${data.slug}/manage`, 'Back to check-in'))));
  scanResult(card, data.peek.result === 'valid');
}
