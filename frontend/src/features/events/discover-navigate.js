/* In-app navigation. Tapping Directions dives into a full-screen map (the map starts zoomed out and falls onto the venue),
   plans a route with our own server, then can follow your position. Your location is read only while this screen is open,
   is never stored, and is sent to the server only to plan or re-plan a route. No live traffic, no voice. */
import { h, icon, iconButton } from './ui.js';
import { venueMapUrls } from './venue.js';
import { formatDistance, formatDuration } from './discover-map-points.js';
import { pathLengths, progress, stepPositions, turnIcon, duePrompts } from './navigation-core.js';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const MODES = [['drive', 'car', 'Drive'], ['motorcycle', 'motorcycle', 'Motorcycle'], ['walk', 'walk', 'Walk']];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const FOCUSABLE = 'a[href],button:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';

const here = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error('Your browser can’t share its location.'));
  navigator.geolocation.getCurrentPosition((p) => resolve([p.coords.latitude, p.coords.longitude]),
    () => reject(new Error('Allow location to get directions here, or open them in Google Maps.')),
    { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 });
});

export function openNavigation({ L, event, request, originEl, signal, onClose }) {
  const dest = [event.venuePin.lat, event.venuePin.lon];
  const prevFocus = document.activeElement;
  let state = 'locating', route = null, cum = null, stepAt = null, from = null, mode = 'drive';
  let following = true, watch = null, wake = null, closed = false, offCount = 0, lastStep = -1, busy = false, flight = Promise.resolve();
  let layer = null, you = null, map, said = new Set(), muted = false;
  try { muted = localStorage.getItem('ll-nav-muted') === '1'; } catch { /* storage can be unavailable */ }
  /* Spoken prompts use the device's own voice, so there is nothing to download and nothing leaves the phone. */
  const canSpeak = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  function speak(text) {
    if (!canSpeak || muted || !text) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = document.documentElement.lang || navigator.language || 'en'; speechSynthesis.speak(u); } catch { /* speech is a nice extra, never required */ }
  }

  const canvas = h('div', { class: 'ev-nav-map' });
  const live = h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const top = h('header', { class: 'ev-nav-top n-out' });
  const bottom = h('div', { class: 'ev-nav-bottom n-out' });
  const recenter = h('button', { type: 'button', class: 'btn btn-secondary ev-ib ev-nav-recenter', 'aria-label': 'Recenter on me', title: 'Recenter on me', hidden: true, 'data-no-icon': '', onclick: () => { following = true; recenter.hidden = true; if (from) map.flyTo(from, Math.max(map.getZoom(), 17), { duration: reduced() ? 0 : .5 }); } }, icon('pin', 18));
  const voiceBtn = canSpeak ? h('button', { type: 'button', class: 'btn btn-secondary ev-ib ev-nav-voice', 'data-no-icon': '', onclick: () => {
    muted = !muted; try { localStorage.setItem('ll-nav-muted', muted ? '1' : '0'); } catch { /* ignore */ }
    if (muted) try { speechSynthesis.cancel(); } catch { /* ignore */ }
    paintVoice(); live.textContent = muted ? 'Voice guidance off.' : 'Voice guidance on.';
  } }) : null;
  function paintVoice() {
    if (!voiceBtn) return;
    const label = muted ? 'Turn voice guidance on' : 'Turn voice guidance off';
    voiceBtn.setAttribute('aria-label', label); voiceBtn.title = label; voiceBtn.setAttribute('aria-pressed', String(!muted));
    voiceBtn.replaceChildren(icon(muted ? 'muted' : 'volume', 18));
  }
  paintVoice();
  const closeBtn = iconButton('x', 'Close directions', () => close(), { 'data-no-icon': '', class: 'btn btn-secondary ev-ib ev-nav-close' });
  const root = h('div', { class: 'ev-nav', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Directions to ' + event.title },
    canvas, h('div', { class: 'ev-nav-vignette', 'aria-hidden': 'true' }), top, bottom, recenter, voiceBtn, closeBtn, live);

  const urls = venueMapUrls(event);
  const gmaps = () => urls ? h('a', { class: 'btn btn-secondary', href: urls.directions, target: '_blank', rel: 'noopener noreferrer', 'data-no-icon': '' }, icon('link', 16), 'Open in Google Maps') : null;
  const status = (text) => { top.replaceChildren(h('p', { class: 'ev-nav-status', text })); bottom.replaceChildren(); };

  function fail(message) {
    state = 'error';
    top.replaceChildren(h('p', { class: 'ev-nav-status', text: message || 'Couldn’t plan that route right now.' }));
    bottom.replaceChildren(h('div', { class: 'ev-actions' }, gmaps(), h('button', { type: 'button', class: 'btn btn-secondary', 'data-no-icon': '', onclick: () => close() }, icon('x', 16), 'Close')));
  }

  /* The dive: start high above the map, fall onto the venue, then settle on the route. */
  function dive() {
    if (reduced()) { map.setView(dest, 15, { animate: false }); root.classList.add('landed'); return Promise.resolve(); }
    map.setView(dest, 3, { animate: false });
    return new Promise((resolve) => {
      let done = false; const land = () => { if (done) return; done = true; root.classList.add('landed'); resolve(); };
      setTimeout(() => { if (closed) return land(); map.once('moveend', land); map.flyTo(dest, 15, { duration: 2.8, easeLinearity: .08 }); }, 420);
      setTimeout(land, 4600);
    });
  }

  function draw() {
    layer?.remove();
    const line = L.polyline(route.path, { className: 'ev-route-line', interactive: false });
    layer = L.layerGroup([line, L.circleMarker(route.path[0], { radius: 7, className: 'ev-route-start', interactive: false })]).addTo(map);
    return line;
  }
  function youAt(pos) {
    if (!you) you = L.circleMarker(pos, { radius: 9, className: 'ev-nav-you', interactive: false }).addTo(map); else you.setLatLng(pos);
  }

  async function plan() {
    busy = true; status('Planning your route…');
    try {
      const out = await request('/api/events', 'POST', { action: 'route', slug: event.slug, from, mode });
      if (closed) return;
      route = out; cum = pathLengths(out.path); stepAt = stepPositions(out, cum); lastStep = -1; offCount = 0;
      const line = draw(); youAt(from);
      await flight;
      if (closed) return;
      map.fitBounds(line.getBounds(), { paddingTopLeft: [40, 110], paddingBottomRight: [40, 230], maxZoom: 16, animate: !reduced() });
      preview();
    } catch (error) { if (!closed) fail(error?.message); } finally { busy = false; }
  }

  function preview() {
    state = 'preview';
    top.replaceChildren(h('div', { class: 'ev-nav-sum' }, h('strong', { text: `${formatDistance(route.meters)} · ${formatDuration(route.seconds)}` }), h('small', { text: 'to ' + event.title })),
      h('div', { class: 'ev-route-modes', role: 'group', 'aria-label': 'Travel mode' }, ...MODES.map(([key, ic, label]) => h('button', {
        type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': label, title: label, 'aria-pressed': String(key === mode), 'data-no-icon': '',
        onclick: () => { if (key !== mode && !busy) { mode = key; plan(); } } }, icon(ic, 18)))));
    const steps = route.steps.length ? h('details', { class: 'ev-route-steps' }, h('summary', { text: `Turn by turn (${route.steps.length} steps)` }),
      h('ol', {}, ...route.steps.map((s) => h('li', {}, h('span', { text: s.text }), s.meters ? h('small', { text: ' ' + formatDistance(s.meters) }) : null)))) : null;
    bottom.replaceChildren(h('button', { type: 'button', class: 'btn btn-primary ev-nav-start', 'data-no-icon': '', onclick: begin }, icon('route', 18), 'Start'),
      h('p', { class: 'ev-note', text: route.estimate }), steps, h('div', { class: 'ev-actions' }, gmaps()));
    bottom.querySelector('.ev-nav-start')?.focus({ preventScroll: true });
  }

  async function begin() {
    state = 'navigating'; following = true; recenter.hidden = true;
    try { wake = await navigator.wakeLock?.request('screen'); } catch { wake = null; }
    map.flyTo(from, 17, { duration: reduced() ? 0 : 1 });
    watch = navigator.geolocation.watchPosition(onFix, () => { live.textContent = 'Your location is not updating.'; }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 });
    said = new Set(); speak(route.steps[0] ? `Starting route. ${route.steps[0].text}` : 'Starting route.');
    renderNav(progress(route, cum, stepAt, from));
  }

  function onFix(p) {
    if (state !== 'navigating' || closed) return;
    from = [p.coords.latitude, p.coords.longitude]; youAt(from);
    const g = progress(route, cum, stepAt, from);
    offCount = g.offRoute ? offCount + 1 : 0;
    if (g.arrived) return arrive();
    renderNav(g);
    if (following) map.panTo(from, { animate: !reduced() });
  }

  function renderNav(g) {
    const s = route.steps[g.step + 1] ?? route.steps[g.step];
    if (offCount === 3) speak('You are off the route.');
    if (offCount >= 3) {
      top.replaceChildren(h('div', { class: 'ev-nav-turn' }, icon('route', 28), h('div', {}, h('strong', { text: 'You’re off the route' }), h('small', { text: 'Plan a new route from where you are.' }))));
      bottom.replaceChildren(h('div', { class: 'ev-actions' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-no-icon': '', disabled: busy, onclick: reroute }, icon('route', 16), 'Reroute'), endBtn()));
      return;
    }
    top.replaceChildren(h('div', { class: 'ev-nav-turn' }, icon(turnIcon(s?.text), 28), h('div', {}, h('strong', { text: s?.text ?? 'Follow the route' }), h('small', { text: 'In ' + formatDistance(g.toNext) }))));
    bottom.replaceChildren(h('div', { class: 'ev-nav-sum' }, h('strong', { text: `${formatDistance(g.metersLeft)} · ${formatDuration(g.secondsLeft)} left` }), h('small', { text: route.estimate })),
      h('div', { class: 'ev-actions' }, endBtn(), gmaps()));
    if (g.step !== lastStep) { lastStep = g.step; live.textContent = s?.text ?? ''; }
    if (state === 'navigating') for (const line of duePrompts(route, g, said, mode)) speak(line);
  }
  const endBtn = () => h('button', { type: 'button', class: 'btn btn-secondary', 'data-no-icon': '', onclick: () => close() }, icon('x', 16), 'End');

  async function reroute() {
    if (busy) return;
    state = 'preview'; stopWatch(); await plan();
    if (state === 'preview') begin();
  }

  function arrive() {
    state = 'arrived'; stopWatch();
    top.replaceChildren(h('div', { class: 'ev-nav-turn' }, icon('pin', 28), h('div', {}, h('strong', { text: 'You’ve arrived' }), h('small', { text: event.title }))));
    bottom.replaceChildren(h('div', { class: 'ev-actions' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-no-icon': '', onclick: () => close() }, 'Done')));
    live.textContent = 'You have arrived.'; speak('You have arrived.');
  }

  function stopWatch() {
    if (watch != null) navigator.geolocation.clearWatch(watch); watch = null;
    try { wake?.release(); } catch { /* the lock may already be gone */ } wake = null;
  }

  function close() {
    if (closed) return; closed = true;
    stopWatch(); if (canSpeak) try { speechSynthesis.cancel(); } catch { /* ignore */ }
    document.removeEventListener('keydown', keys, true); signal?.removeEventListener('abort', close);
    const done = () => { map.remove(); root.remove(); prevFocus?.focus?.({ preventScroll: true }); onClose?.(); };
    root.classList.remove('open');
    if (reduced()) done(); else setTimeout(done, 520);
  }
  function keys(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const items = [...root.querySelectorAll(FOCUSABLE)].filter((el) => !el.hidden && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (document.activeElement === last || !root.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
  }

  const r = originEl?.getBoundingClientRect?.();
  root.style.setProperty('--ox', (r ? r.left + r.width / 2 : innerWidth / 2) + 'px');
  root.style.setProperty('--oy', (r ? r.top + r.height / 2 : innerHeight / 2) + 'px');
  document.body.append(root);
  map = L.map(canvas, { zoomControl: false, attributionControl: true, zoomAnimation: !reduced(), fadeAnimation: !reduced(), maxZoom: 19, minZoom: 2, worldCopyJump: true });
  map.attributionControl.setPrefix(false);
  L.tileLayer(TILES, { maxZoom: 19, attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>', referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(map);
  L.marker(dest, { icon: L.divIcon({ html: h('div', { class: 'ev-mk sel' }, icon('pin', 20)), className: 'ev-mk-wrap', iconSize: [44, 44], iconAnchor: [22, 22] }), interactive: false, keyboard: false }).addTo(map);
  map.on('dragstart', () => { if (state === 'navigating') { following = false; recenter.hidden = false; } });
  document.addEventListener('keydown', keys, true);
  signal?.addEventListener('abort', close, { once: true });
  map.setView(dest, reduced() ? 15 : 3, { animate: false });
  if (reduced()) root.classList.add('open'); else requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
  closeBtn.focus({ preventScroll: true });

  status('Finding your location…');
  flight = dive();
  here().then((pos) => { from = pos; return plan(); }, (e) => fail(e.message));
  return close;
}
