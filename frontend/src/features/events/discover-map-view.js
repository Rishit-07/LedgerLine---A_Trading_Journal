/* The full Discover map. Loaded only when someone opens it, so Leaflet and map tiles never slow down the list.
   Pins are exact only where the API allows it. Directions use our own route when the server supports it,
   and always offer Google Maps too. Location is asked for only when someone taps directions. */
import { h, icon, iconButton, dayLabel, timeOf, coverStyle } from './ui.js';
import { whereLine } from './parts.js';
import { venueMapUrls } from './venue.js';
import { validPin, formatDistance, formatDuration } from './discover-map-points.js';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const MODES = [['drive', 'car', 'Drive'], ['motorcycle', 'motorcycle', 'Motorcycle'], ['walk', 'walk', 'Walk']];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export async function mountDiscoverMap(root, { request, routing = false, signal, coverLoader, onChange } = {}) {
  const [{ default: L }] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]);
  if (signal?.aborted) return null;

  const canvas = h('div', { class: 'ev-mapv-canvas', role: 'application', 'aria-label': 'Events map. Use the arrow keys to move and plus or minus to zoom.' });
  const tilesNote = h('p', { class: 'ev-note ev-mapv-note', role: 'status', hidden: true });
  const emptyNote = h('div', { class: 'ev-mapv-empty', hidden: true }, h('strong', { text: 'No events to show on the map' }),
    h('span', { text: 'Online events and events without a location stay in the list. Try another filter.' }));
  const panel = h('div', { class: 'ev-route n-out', hidden: true, 'aria-live': 'polite' });
  const strip = h('div', { class: 'ev-mapv-strip', role: 'list', 'aria-label': 'Events on the map, soonest first' });
  root.replaceChildren(canvas, emptyNote, tilesNote, panel, strip);

  const map = L.map(canvas, { zoomControl: true, scrollWheelZoom: true, attributionControl: true, zoomAnimation: !reduced(), fadeAnimation: !reduced(), maxZoom: 19, minZoom: 2, worldCopyJump: true })
    .setView([20, 0], 2);
  map.attributionControl.setPrefix(false);
  L.tileLayer(TILES, { maxZoom: 19, attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>', referrerPolicy: 'strict-origin-when-cross-origin' })
    .on('tileerror', () => { tilesNote.textContent = 'Map tiles aren’t loading. The list still works.'; tilesNote.hidden = false; })
    .on('tileload', () => { tilesNote.hidden = true; })
    .addTo(map);
  const resize = new ResizeObserver(() => map.invalidateSize());
  resize.observe(canvas);

  let cards = [], markers = new Map(), index = -1, routeLayer = null, active = null;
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
    if (exact && routing) actions.push(iconButton('route', 'Directions on this map', () => { select(i, { pan: true, scroll: true }); startRoute(i); }, { 'data-no-icon': '' }));
    else if (urls) actions.push(h('a', { class: 'btn btn-secondary ev-ib', href: urls.directions, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Get directions in Google Maps', title: 'Get directions in Google Maps', 'data-no-icon': '' }, icon('route', 18)));
    return h('article', { class: 'ev-mc', role: 'listitem', 'data-slug': event.slug, onclick: (ev) => { if (!ev.target.closest('a,button')) select(i, { pan: true, scroll: true }); } },
      h('div', { class: 'ev-mc-top' }, thumb, h('div', { class: 'ev-mc-copy' },
        h('small', { class: 'ev-mc-when', text: `${day.main} · ${timeOf(event.startsAt)}` }),
        h('b', { text: event.title }),
        h('small', { class: 'ev-row-location' }, icon('pin', 14), h('span', { text: event.venue && event.format === 'in_person' ? event.venue : whereLine(event) })))),
      h('div', { class: 'ev-mc-facts' },
        event.going ? h('span', { class: 'ev-tag', text: `${event.going} going` }) : null,
        point.kind === 'area' ? h('span', { class: 'ev-mc-note' }, icon('lock', 13), 'Exact spot shared after you RSVP') : null),
      h('div', { class: 'ev-actions ev-mc-actions' }, ...actions));
  }

  function select(i, { pan = true, scroll = true } = {}) {
    if (i < 0 || i >= cards.length) return;
    const changed = i !== index;
    index = i;
    const { point, event } = cards[i];
    for (const [id, m] of markers) m.el.classList.toggle('sel', id === point.id);
    [...strip.children].forEach((c, k) => c.classList.toggle('sel', k === i));
    if (pan) {
      const zoom = Math.max(map.getZoom(), point.kind === 'area' ? 11 : 15);
      if (reduced()) map.setView([point.lat, point.lon], zoom, { animate: false }); else map.flyTo([point.lat, point.lon], zoom, { duration: .6 });
    }
    if (scroll) scrollToCard(i);
    if (changed && active && active.slug !== event.slug) clearRoute();
    onChange?.(event);
  }

  let programmatic = false, settle, timer;
  function scrollToCard(i) {
    const kid = strip.children[i]; if (!kid) return;
    programmatic = true; clearTimeout(settle);
    strip.scrollTo({ left: kid.offsetLeft - (strip.clientWidth - kid.offsetWidth) / 2, behavior: reduced() ? 'auto' : 'smooth' });
    settle = setTimeout(() => { programmatic = false; }, 600);
  }
  strip.addEventListener('scroll', () => {
    if (programmatic) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const mid = strip.scrollLeft + strip.clientWidth / 2;
      let best = 0, gap = Infinity;
      [...strip.children].forEach((k, n) => { const d = Math.abs(k.offsetLeft + k.offsetWidth / 2 - mid); if (d < gap) { gap = d; best = n; } });
      if (best !== index) select(best, { pan: true, scroll: false });
    }, 110);
  }, { passive: true });

  /* Directions inside the map. Needs the person's location, asked for only here. */
  const here = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(Object.assign(new Error('Your browser can’t share its location.'), { soft: true }));
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => reject(Object.assign(new Error('Allow location to plan a route here, or open the directions in Google Maps.'), { soft: true })),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
  });
  const externalLink = (event) => {
    const urls = venueMapUrls(event);
    return urls ? h('a', { class: 'btn btn-secondary', href: urls.directions, target: '_blank', rel: 'noopener noreferrer', 'data-no-icon': '' }, icon('link', 16), 'Open in Google Maps') : null;
  };
  function clearRoute() {
    routeLayer?.remove(); routeLayer = null; active = null; panel.hidden = true; panel.replaceChildren();
  }
  async function startRoute(i, mode = 'drive') {
    const { event } = cards[i];
    active = { slug: event.slug, from: active?.slug === event.slug ? active.from : null, mode };
    panel.hidden = false;
    panel.replaceChildren(h('p', { class: 'ev-note', text: 'Finding your location…' }));
    try {
      if (!active.from) active.from = await here();
      if (signal?.aborted) return;
      panel.replaceChildren(h('p', { class: 'ev-note', text: 'Planning your route…' }));
      const out = await request('/api/events', 'POST', { action: 'route', slug: event.slug, from: active.from, mode });
      if (signal?.aborted || active?.slug !== event.slug) return;
      showRoute(i, out);
    } catch (error) {
      if (signal?.aborted || active?.slug !== event.slug) return;
      panel.replaceChildren(h('div', { class: 'ev-route-head' }, h('strong', { text: 'Directions' }), iconButton('x', 'Close directions', clearRoute, { 'data-no-icon': '' })),
        h('p', { class: 'ev-note', text: error?.message || 'Couldn’t plan that route right now.' }), externalLink(event));
    }
  }
  function showRoute(i, out) {
    const { event } = cards[i];
    routeLayer?.remove();
    const line = L.polyline(out.path, { className: 'ev-route-line', interactive: false });
    const start = L.circleMarker(out.path[0], { radius: 7, className: 'ev-route-start', interactive: false });
    routeLayer = L.layerGroup([line, start]).addTo(map);
    map.fitBounds(line.getBounds(), { padding: [48, 48], maxZoom: 16, animate: !reduced() });
    const modes = h('div', { class: 'ev-route-modes', role: 'group', 'aria-label': 'Travel mode' }, ...MODES.map(([key, ic, label]) =>
      h('button', { type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': label, title: label, 'aria-pressed': String(key === out.mode), 'data-no-icon': '', onclick: () => { if (key !== out.mode) startRoute(i, key); } }, icon(ic, 18))));
    const steps = out.steps.length ? h('details', { class: 'ev-route-steps' }, h('summary', { text: `Turn by turn (${out.steps.length} steps)` }),
      h('ol', {}, ...out.steps.map((s) => h('li', {}, h('span', { text: s.text }), s.meters ? h('small', { text: ' ' + formatDistance(s.meters) }) : null)))) : null;
    panel.replaceChildren(
      h('div', { class: 'ev-route-head' }, h('div', {}, h('strong', { text: `${formatDistance(out.meters)} · ${formatDuration(out.seconds)}` }), h('small', { class: 'ev-note', text: ' to ' + event.title })), modes,
        iconButton('x', 'Close directions', clearRoute, { 'data-no-icon': '' })),
      h('p', { class: 'ev-note', text: out.estimate }), steps, externalLink(event));
  }

  function setCards(next) {
    const keep = cards[index]?.event.slug;
    cards = next;
    drawPins();
    strip.replaceChildren(...cards.map(cardEl));
    emptyNote.hidden = cards.length > 0; strip.hidden = !cards.length;
    if (!cards.length) { index = -1; clearRoute(); return; }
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
    destroy() { clearTimeout(timer); clearTimeout(settle); resize.disconnect(); map.remove(); root.replaceChildren(); },
  };
}
