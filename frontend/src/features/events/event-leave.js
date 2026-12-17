/* "When should I leave?" on the event page. The location is asked for when the button is tapped, sent once to plan the trip, and not stored. */
import { h, icon } from './ui.js';
import { leaveText, toPoint } from './navigation-core.js';
import { formatDuration } from './discover-map-points.js';

/** One sentence from a route answer: when to leave, or just how long the drive takes. */
export function leaveSummary(out, now = Date.now()) {
  if (!out || !Number.isFinite(out.seconds)) return '';
  const trip = `${formatDuration(out.seconds)} by car${out.delaySeconds >= 120 ? `, ${formatDuration(out.delaySeconds)} of it traffic` : ''}.`;
  const lv = leaveText(out.leave, now);
  return lv ? `${lv.headline}. ${trip} ${lv.detail}` : trip;
}

function position() {
  const ask = (enableHighAccuracy) => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy, timeout: 10_000, maximumAge: 60_000 }));
  return ask(true).catch(() => ask(false));
}

export function leaveRow({ event, request, signal }) {
  const note = h('span', { class: 'ev-note', text: 'Find out when to set off to be there for the start.' });
  const status = h('span', { class: 'ev-note', role: 'status', 'aria-live': 'polite' });
  const btn = h('button', { type: 'button', class: 'btn btn-secondary', 'data-no-icon': '' }, icon('route', 16), 'When to leave');
  btn.addEventListener('click', async () => {
    if (!navigator.geolocation) { status.textContent = 'This browser can’t share your location.'; return; }
    btn.disabled = true; status.textContent = 'Checking traffic…';
    try {
      const pos = await position();
      if (signal?.aborted) return;
      const out = await request('/api/events', 'POST', { action: 'route', slug: event.slug, from: toPoint([pos.coords.latitude, pos.coords.longitude]), mode: 'drive' });
      status.textContent = leaveSummary(out) || 'No route was found. Open directions instead.';
    } catch (error) {
      status.textContent = error?.code === 1 ? 'Location is blocked for this site. Allow it in your browser settings and try again.' : (error?.message || 'Couldn’t work that out right now.');
    } finally { btn.disabled = false; }
  });
  return h('li', { class: 'ev-ready-item' }, h('div', {}, h('strong', { text: 'Leave by' }), note, status), h('div', { class: 'ev-ready-actions' }, btn));
}
