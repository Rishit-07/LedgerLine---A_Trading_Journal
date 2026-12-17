/* The full Discover map. Loaded only when someone opens it, so Leaflet and map tiles never slow down the list.
   Pins are exact only where the API allows it. Directions use our own route when the server supports it,
   and always offer Google Maps too. Location is asked for only when someone taps directions. */
import { h, icon, iconButton, dayLabel, timeOf, coverStyle } from './ui.js';
import { goingBadge, whereLine } from './parts.js';
import { venueMapUrls } from './venue.js';
import { validPin } from './discover-map-points.js';
import { openNavigation } from './discover-navigate.js';
import { travelLabel } from './discover-travel.js';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Use physical viewport geometry, not offsetLeft plus a scrollLeft assumed to be positive.
// scrollLeft is negative in RTL and offsetLeft may be relative to a different positioned ancestor.
export function mapCardCenterOffset(strip, card) {
  const viewport = strip.getBoundingClientRect(), item = card.getBoundingClientRect();
  // CSS zoom changes rendered rectangles, but scrollBy still takes element CSS pixels.
  const scale = viewport.width / (strip.offsetWidth || viewport.width || 1) || 1;
  return (item.left + item.width / 2 - (viewport.left + viewport.width / 2)) / scale;
}

export async function mountDiscoverMap(root, { request, routing = false, signal, coverLoader, viewer, onChange, travelOf = () => null } = {}) {
  const [{ default: L }] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
  if (signal?.aborted) return null;

  const canvas = h('div', { class: 'ev-mapv-canvas', role: 'application', 'aria-label': 'Events map. Use the arrow keys to move and plus or minus to zoom.' });
  const tilesNote = h('p', { class: 'ev-note ev-mapv-note', role: 'status', hidden: true });
  const emptyNote = h('div', { class: 'ev-mapv-empty', hidden: true }, h('strong', { text: 'No events to show on the map' }),
    h('span', { text: 'Online events and events without a location stay in the list. Try another filter.' }));
  const strip = h('div', { class: 'ev-mapv-strip', role: 'list', 'aria-label': 'Events on the map, soonest first' });
  root.replaceChildren(canvas, emptyNote, tilesNote, strip);

  const map = L.map(canvas, { zoomControl: true, scrollWheelZoom: true, attributionControl: true, zoomAnimation: !reduced(), fadeAnimation: !reduced(), maxZoom: 19, minZoom: 2, worldCopyJump: true })
    .setView([20, 0], 2);
  map.attributionControl.setPrefix(false);
  L.tileLayer(TILES, { maxZoom: 19, attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>', referrerPolicy: 'strict-origin-when-cross-origin' })
    .on('tileerror', () => { tilesNote.textContent = 'Map tiles aren’t loading. The list still works.'; tilesNote.hidden = false; })
    .on('tileload', () => { tilesNote.hidden = true; })
    .addTo(map);
  const resize = new ResizeObserver(() => map.invalidateSize());
  resize.observe(canvas);

  let cards = [], markers = new Map(), index = -1, closeNav = null;
  const layer = L.layerGroup().addTo(map);

  const markerEl = (point) => {
    const el = h('div', { class: 'ev-mk' + (point.kind === 'area' ? ' area' : '') }, icon('pin', 20));
    if (point.events.length > 1) el.append(h('b', { class: 'ev-mk-n', text: String(point.events.length) }));
    return el;
  };

  function drawPins() {
    layer.clearLayers(); markers = new Map();
    const seen = new Map();
    cards.forEach((card, i) => { if (!seen.has(card.point.id)) seen.set(card.point.id, { point: card.point, first: i }); });
    for (const { point, first } of seen.values()) {
      const el = markerEl(point);
      const label = point.kind === 'area' ? `${point.events.length} ${point.events.length === 1 ? 'event' : 'events'} in ${point.city || 'this city'}. Exact spot shared after RSVP.` : point.events[0].title;
      const marker = L.marker([point.lat, point.lon], { icon: L.divIcon({ html: el, className: 'ev-mk-wrap', iconSize: [44, 44], iconAnchor: [22, 22] }), keyboard: true, title: label, alt: label, riseOnHover: true })
        .on('click', () => select(first, { pan: false, scroll: true }));
      layer.addLayer(marker);
      if (point.kind === 'area') layer.addLayer(L.circle([point.lat, point.lon], { radius: 2600, className: 'ev-halo', interactive: false }));
      markers.set(point.id, { el, marker });
    }
  }

  function cardEl({ event, point }, i) {
    const exact = validPin(event.venuePin);
    const urls = venueMapUrls(event);
    const thumb = h('span', { class: 'ev-thumb', style: coverStyle(event.cover), 'aria-hidden': 'true' });
    coverLoader?.(thumb, event);
    const day = dayLabel(event.startsAt);
    const actions = [h('a', { class: 'btn btn-primary ev-mc-open', href: '/e/' + event.slug, 'data-no-icon': '' }, icon('forward', 18), 'Open')];
    if (exact && routing) actions.push(iconButton('route', 'Directions', (ev) => { select(i, { pan: true, scroll: true }); closeNav?.(); closeNav = openNavigation({ L, event, request, originEl: ev.currentTarget, signal, onClose: () => { closeNav = null; } }); }, { 'data-no-icon': '' }));
    else if (urls) actions.push(h('a', { class: 'btn btn-secondary ev-ib', href: urls.directions, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Get directions in Google Maps', title: 'Get directions in Google Maps', 'data-no-icon': '' }, icon('route', 18)));
    return h('article', { class: 'ev-mc', role: 'listitem', 'data-slug': event.slug, onclick: (ev) => { if (!ev.target.closest('a,button')) select(i, { pan: true, scroll: true }); } },
      h('div', { class: 'ev-mc-top' }, thumb, h('div', { class: 'ev-mc-copy' },
        h('small', { class: 'ev-mc-when', text: `${day.main} · ${timeOf(event.startsAt)}` }),
        h('b', { text: event.title }),
        h('small', { class: 'ev-row-location' }, icon('pin', 14), h('span', { text: event.venue && event.format === 'in_person' ? event.venue : whereLine(event) })))),
      h('div', { class: 'ev-mc-facts' }, travelOf(event.slug) ? h('span', { class: 'ev-travel' }, icon('car', 13), travelLabel(travelOf(event.slug))) : null,
        goingBadge(event, viewer),
        point.kind === 'area' ? h('span', { class: 'ev-mc-note' }, icon('lock', 13), 'Exact spot shared after you RSVP') : null),
      h('div', { class: 'ev-actions ev-mc-actions' }, ...actions));
  }

  function select(i, { pan = true, scroll = true } = {}) {
    if (i < 0 || i >= cards.length) return;
    index = i;
    const { point, event } = cards[i];
    for (const [id, m] of markers) m.el.classList.toggle('sel', id === point.id);
    [...strip.children].forEach((c, k) => c.classList.toggle('sel', k === i));
    if (pan) {
      const zoom = Math.max(map.getZoom(), point.kind === 'area' ? 11 : 15);
      if (reduced()) map.setView([point.lat, point.lon], zoom, { animate: false }); else map.flyTo([point.lat, point.lon], zoom, { duration: .6 });
    }
    if (scroll) scrollToCard(i);
    onChange?.(event);
  }

  let programmatic = false, settle, timer;
  function scrollToCard(i) {
    const kid = strip.children[i]; if (!kid) return;
    programmatic = true; clearTimeout(settle);
    strip.scrollBy({ left: mapCardCenterOffset(strip, kid), behavior: reduced() ? 'auto' : 'smooth' });
    settle = setTimeout(() => { programmatic = false; }, 600);
  }
  strip.addEventListener('scroll', () => {
    if (programmatic) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      let best = 0, gap = Infinity;
      [...strip.children].forEach((k, n) => { const d = Math.abs(mapCardCenterOffset(strip, k)); if (d < gap) { gap = d; best = n; } });
      if (best !== index) select(best, { pan: true, scroll: false });
    }, 110);
  }, { passive: true });

  function setCards(next) {
    const keep = cards[index]?.event.slug;
    cards = next;
    drawPins();
    strip.replaceChildren(...cards.map(cardEl));
    emptyNote.hidden = cards.length > 0; strip.hidden = !cards.length;
    if (!cards.length) { index = -1; return; }
    const at = Math.max(0, cards.findIndex((c) => c.event.slug === keep));
    index = -1;
    const pts = [...new Map(cards.map((c) => [c.point.id, [c.point.lat, c.point.lon]])).values()];
    if (pts.length === 1) map.setView(pts[0], cards[0].point.kind === 'area' ? 11 : 15, { animate: false });
    else map.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 14, animate: false });
    select(at, { pan: false, scroll: true });
  }

  return {
    setCards,
    /** Highlight a pin while the pointer is over its row in the list. */
    preview(slug) {
      for (const m of markers.values()) m.el.classList.remove('hover');
      const card = slug && cards.find((c) => c.event.slug === slug);
      if (card) markers.get(card.point.id)?.el.classList.add('hover');
    },
    invalidate: () => map.invalidateSize(),
    destroy() { closeNav?.(); clearTimeout(timer); clearTimeout(settle); resize.disconnect(); map.remove(); root.replaceChildren(); },
  };
}
