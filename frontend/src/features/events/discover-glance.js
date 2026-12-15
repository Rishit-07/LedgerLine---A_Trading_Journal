/* "At a glance" under the laptop map: the next seven days, the busiest cities and the next event. All of it is counted from the events already loaded, so nothing here is estimated. */
import { h, icon, dayLabel } from './ui.js';
import { ymd, addDays } from './discover-map-points.js';
import { cityKey } from './discover-filters.js';

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
const localDay = (iso) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? ymd(d) : ''; };

/** Pure: counts per day for the next `days` days and the top cities. */
export function glanceStats(events, now = new Date(), days = 7) {
  const counts = new Map();
  for (const e of events) { const k = localDay(e.startsAt); counts.set(k, (counts.get(k) ?? 0) + 1); }
  const strip = Array.from({ length: days }, (_, i) => { const d = addDays(now, i); const key = ymd(d); return { key, label: WEEKDAY.format(d), date: d.getDate(), count: counts.get(key) ?? 0 }; });
  const byCity = new Map();
  for (const e of events) {
    const key = cityKey(e); if (!key) continue;
    const row = byCity.get(key) ?? { key, name: [e.city, e.country].filter(Boolean).join(', '), count: 0 };
    row.count++; byCity.set(key, row);
  }
  const cities = [...byCity.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 5);
  return { strip, cities, next: events.find((e) => new Date(e.startsAt) >= now) ?? null };
}

export function buildGlance({ onDay, onCity }) {
  const el = h('aside', { class: 'ev-glance', 'aria-label': 'At a glance' });
  function update(dayEvents, cityEvents, { day = '', cityKeyOn = '' } = {}) {
    const s = glanceStats(dayEvents), events = dayEvents;
    s.cities = glanceStats(cityEvents).cities;
    const days = h('div', { class: 'ev-glance-days', role: 'group', 'aria-label': 'Next 7 days' }, ...s.strip.map((d) => h('button', {
      type: 'button', class: 'ev-gday', 'aria-pressed': String(day === d.key), 'data-no-icon': '', disabled: !d.count && day !== d.key,
      'aria-label': `${d.label} ${d.date}, ${d.count} ${d.count === 1 ? 'event' : 'events'}`, onclick: () => onDay(d.key),
    }, h('small', { text: d.label }), h('b', { text: String(d.date) }), h('i', { text: d.count ? String(d.count) : '·' }))));
    const cities = s.cities.length ? h('div', { class: 'ev-glance-cities' }, h('h3', { text: 'Busiest cities' }),
      h('ul', {}, ...s.cities.map((c) => h('li', {}, h('button', { type: 'button', 'aria-pressed': String(cityKeyOn === c.key), 'data-no-icon': '', onclick: () => onCity(c.key) },
        icon('pin', 14), h('span', { text: c.name }), h('b', { text: String(c.count) })))))) : null;
    el.replaceChildren(h('h3', { text: 'Next 7 days' }), days, ...(cities ? [cities] : []));
    el.hidden = !events.length;
  }
  return { el, update };
}
