/* Small building blocks for the Events pages. Text always goes in as textContent, never as markup. */
import { toast } from '../notifications/toast.js';

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'data') for (const [d, dv] of Object.entries(v)) el.dataset[d] = dv === true ? '' : dv;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
export const say = (message) => toast(message);

const PATHS = {
  flag: '<path d="M5 21V4m0 1c5-5 9 4 14 0v10c-5 4-9-5-14 0"/>',
  mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6"/>',
  timeline: '<path d="M5 5v14M10 6h9m-9 6h9m-9 6h9"/><circle cx="5" cy="6" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="5" cy="18" r="1"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  target: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.5"/><path d="m4 17 5-4 4 3 3-5 4 6"/>',
  pin: '<path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10l5-3v10l-5-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  share: '<path d="M12 16V3m-4 4 4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  forward: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  up: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  scan: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><rect x="8" y="8" width="3" height="3"/><rect x="13" y="8" width="3" height="3"/><rect x="8" y="13" width="3" height="3"/><path d="M14 14h2v2"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  'user-plus': '<circle cx="9" cy="7" r="3.5"/><path d="M2.5 20v-2a4 4 0 0 1 4-4h5a4 4 0 0 1 4 4v2M19 7v6m-3-3h6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c2 .6 3.2 2.2 3.5 5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  sliders: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
  message: '<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H4l1.4-4.1A7.5 7.5 0 1 1 20 11.5Z"/><path d="M9 12h6"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2-3 4m.1 2.8h.01"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 8l8 6 8-6"/>',
  bookmark: '<path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  map: '<path d="M9 5L3.5 7v12L9 17l6 2 5.5-2V5L15 7z"/><path d="M9 5v12M15 7v12"/>',
  route: '<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  car: '<path d="M5 16V11l2-4.5A1.5 1.5 0 0 1 8.4 5.5h7.2A1.5 1.5 0 0 1 17 6.5L19 11v5M4 16h16M7.5 13h.01M16.5 13h.01"/><path d="M6 16v2.5M18 16v2.5"/>',
  motorcycle: '<circle cx="6" cy="16" r="3"/><circle cx="18" cy="16" r="3"/><path d="M6 16l3-7h4l2 4h3M9 9H7M13 9l-2 7"/>',
  volume: '<path d="M4 10v4h3.5L12 18V6L7.5 10zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  muted: '<path d="M4 10v4h3.5L12 18V6L7.5 10zM16 9.5l4 5M20 9.5l-4 5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M12 8.5l-2.5 3.5 2.5 2.5V20M12 8.5l3 3h3M9.5 12L7 14.5"/>',
};
export function icon(name, size = 20) {
  const span = document.createElement('span');
  span.className = 'ev-ico';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`; // static markup, no data
  return span;
}
/** A 44px icon button that always has an accessible name and a tooltip. */
export const iconButton = (name, label, onclick, attrs = {}) => h('button', { type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': label, title: label, onclick, ...attrs }, icon(name));

const viewerTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const tzName = viewerTz;
export const dayKey = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: viewerTz() }).format(new Date(iso));
export const dayLabel = (iso) => {
  const d = new Date(iso), today = dayKey(new Date().toISOString()), tomorrow = dayKey(new Date(Date.now() + 864e5).toISOString());
  const key = dayKey(iso);
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(d);
  return { main: key === today ? 'Today' : key === tomorrow ? 'Tomorrow' : date, sub: new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(d) };
};
export const timeOf = (iso) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
export const fullWhen = (e) => {
  const s = new Date(e.startsAt), t = new Date(e.endsAt);
  const date = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const end = dayKey(e.startsAt) !== dayKey(e.endsAt) ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', ...(s.getFullYear() !== t.getFullYear() ? { year: 'numeric' } : {}) }).format(t) + ', ' : '';
  return { date: date.format(s), time: timeOf(e.startsAt) + ' to ' + end + timeOf(e.endsAt) };
};
export const COVERS = { minimal: ['#5b6ee1', '#2a1f80', 'Minimal'], rose: ['#ff8da1', '#a8324e', 'Rose'], lagoon: ['#5fdcea', '#1d5fa8', 'Lagoon'], ember: ['#ffb36b', '#b24a1a', 'Ember'], fern: ['#5be0a0', '#17724a', 'Fern'], orchid: ['#d9a0ff', '#5b2aa0', 'Orchid'] };
export const coverStyle = (key) => { const [a, b] = COVERS[key] ?? COVERS.minimal; return `background:linear-gradient(150deg,${a},${b})`; };
export const initials = (name = '') => name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase() || '?';
export function download(name, text, type = 'text/calendar') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export const eventLink = (slug) => new URL('/e/' + slug, location.origin).href;
