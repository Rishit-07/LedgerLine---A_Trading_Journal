/* In-app navigation. Tapping Directions dives into a full-screen map (the map starts zoomed out and falls onto the venue),
   plans a route with our own server, then can follow your position. Your location is read only while this screen is open,
   is never stored, and is sent to the server only to plan or re-plan a route. No live traffic, no voice. */
import { h, icon, iconButton } from './ui.js';
import { venueMapUrls } from './venue.js';
import { formatDistance, formatDuration } from './discover-map-points.js';
import { pathLengths, progress, stepPositions, turnIcon, duePrompts, acceptFix, recentSpeed, liveSeconds, spokenDistance, incidentPositions, dueIncidents, toPoint, routeBearing, easeBearing, leaveText } from './navigation-core.js';

const TILT_DEG = 50;
const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const MODES = [['drive', 'car', 'Drive'], ['motorcycle', 'motorcycle', 'Motorcycle'], ['walk', 'walk', 'Walk']];
const clock = (ms) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const FOCUSABLE = 'a[href],button:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';

/** The most natural voice the device has for this language: network and enhanced voices over the basic robot one. */
function bestVoice(lang) {
  const base = lang.slice(0, 2).toLowerCase();
  const pool = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(base));
  const score = (v) => (/natural|enhanced|premium|neural|google/i.test(v.name) ? 3 : 0) + (v.localService ? 0 : 1) + (v.lang.toLowerCase() === lang.toLowerCase() ? 1 : 0);
  return pool.sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** One position fix. Tries the precise way first, then a coarser one (desktops often have no GPS), and says why when it fails. */
function here() {
  const ask = (opts) => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition((p) => resolve([p.coords.latitude, p.coords.longitude]), reject, opts));
  if (!navigator.geolocation) return Promise.reject(Object.assign(new Error('Your browser can’t share its location. Open the directions in Google Maps instead.'), { code: 0 }));
  return ask({ enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 }).catch((e) => {
    if (e.code === 1) throw e;
    return ask({ enableHighAccuracy: false, timeout: 15_000, maximumAge: 300_000 });
  }).catch((e) => {
    const message = e.code === 1
      ? 'Location is blocked for this site. Click the lock icon in the address bar, set Location to Allow, then try again.'
      : 'We couldn’t find your location. Check that location is on for this device, then try again.';
    throw Object.assign(new Error(message), { code: e.code ?? 2 });
  });
}

export function openNavigation({ L, event, request, originEl, signal, onClose }) {
  const dest = [event.venuePin.lat, event.venuePin.lon];
  const prevFocus = document.activeElement;
  let state = 'locating', route = null, cum = null, stepAt = null, from = null, mode = 'drive';
  let following = true, watch = null, wake = null, closed = false, offCount = 0, lastStep = -1, busy = false, flight = Promise.resolve();
  let layer = null, you = null, map, said = new Set(), muted = false, fixes = [], speed = null, weak = false, lastReroute = 0, reroutes = 0, lastG = null, refresh = null, incAt = [], options = [], incEls = [], parks = [], parkOn = false, parkBusy = false, pinned = -1, headingUp = false, tilt = 0, rot = 0, bearing = 0;
  try { muted = localStorage.getItem('ll-nav-muted') === '1'; } catch { /* storage can be unavailable */ }
  /* Spoken prompts use the device's own voice, so there is nothing to download and nothing leaves the phone. */
  const canSpeak = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
  function speak(text) {
    if (!canSpeak || muted || !text) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = document.documentElement.lang || navigator.language || 'en'; const v = bestVoice(u.lang); if (v) u.voice = v; speechSynthesis.speak(u); } catch { /* speech is a nice extra, never required */ }
  }

  const canvas = h('div', { class: 'ev-nav-map' });
  const stage = h('div', { class: 'ev-nav-stage' }, canvas);
  const attr = h('a', { class: 'ev-nav-attr', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener noreferrer', text: '© OpenStreetMap contributors' });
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
  const compassBtn = h('button', { type: 'button', class: 'btn btn-secondary ev-ib ev-nav-compass', 'data-no-icon': '', hidden: true, onclick: () => setHeadingUp(!headingUp) }, icon('compass', 20));
  const tiltBtn = h('button', { type: 'button', class: 'btn btn-secondary ev-ib ev-nav-tilt', 'data-no-icon': '', hidden: true, onclick: () => setTilt(tilt ? 0 : TILT_DEG) }, h('span', { text: '3D' }));
  const root = h('div', { class: 'ev-nav', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Directions to ' + event.title },
    stage, h('div', { class: 'ev-nav-horizon', 'aria-hidden': 'true' }), h('div', { class: 'ev-nav-vignette', 'aria-hidden': 'true' }), attr, top, bottom, recenter, compassBtn, tiltBtn, voiceBtn, closeBtn, live);

  const urls = venueMapUrls(event);
  const gmaps = () => urls ? h('a', { class: 'btn btn-secondary', href: urls.directions, target: '_blank', rel: 'noopener noreferrer', 'data-no-icon': '' }, icon('link', 16), 'Open in Google Maps') : null;
  const status = (text) => { top.replaceChildren(h('p', { class: 'ev-nav-status', text })); bottom.replaceChildren(); };

  /* Rotation. The map is drawn as a square big enough to cover the screen at any angle, then turned; the point under you sits in the lower third. */
  function sizeStage() {
    const w = root.clientWidth || innerWidth, hh = root.clientHeight || innerHeight, big = Math.ceil(Math.hypot(w, hh) * (tilt ? 2.1 : 1));
    const [mw, mh, mx, my] = headingUp ? [big, big, (w - big) / 2, (hh - big) / 2] : [w, hh, 0, 0];
    canvas.style.setProperty('--mw', mw + 'px'); canvas.style.setProperty('--mh', mh + 'px');
    canvas.style.setProperty('--mx', mx + 'px'); canvas.style.setProperty('--my', my + 'px');
    canvas.style.setProperty('--shift', headingUp ? Math.round(Math.min(hh * (tilt ? 0.3 : 0.2), tilt ? 240 : 150)) + 'px' : '0px');
    canvas.style.setProperty('--tilt', tilt + 'deg'); canvas.style.setProperty('--untilt', tilt ? (1 / Math.cos(tilt * Math.PI / 180)).toFixed(3) : '1');
    map?.invalidateSize({ animate: false });
  }
  function setBearing(target) {
    bearing = ((target % 360) + 360) % 360; rot = easeBearing(rot, headingUp ? bearing : 0, headingUp ? 0.45 : 1);
    canvas.style.setProperty('--rot', -rot + 'deg'); canvas.style.setProperty('--unrot', rot + 'deg');
    compassBtn.firstChild?.style.setProperty('transform', `rotate(${-rot}deg)`);
  }
  /* 3D leans the flat map back like a road ahead. The tiles are flat pictures, so there are no raised buildings, only the view. */
  function setTilt(deg) {
    tilt = deg; root.classList.toggle('tilted', !!deg); if (deg && !headingUp) setHeadingUp(true); else { sizeStage(); if (from) map.panTo(from, { animate: false }); }
    tiltBtn.firstChild.textContent = deg ? '2D' : '3D';
    const label = deg ? 'Switch to flat 2D map' : 'Switch to tilted 3D map';
    tiltBtn.setAttribute('aria-label', label); tiltBtn.title = label; tiltBtn.setAttribute('aria-pressed', String(!!deg));
    live.textContent = deg ? 'Tilted 3D view.' : 'Flat 2D view.';
  }
  function setHeadingUp(on) {
    if (!on && tilt) { tilt = 0; root.classList.remove('tilted'); tiltBtn.firstChild.textContent = '3D'; tiltBtn.setAttribute('aria-pressed', 'false'); }
    headingUp = on; root.classList.toggle('heading-up', on); sizeStage();
    if (on) { map.dragging.disable(); following = true; recenter.hidden = true; if (from) map.panTo(from, { animate: false }); setBearing(bearing); }
    else { map.dragging.enable(); setBearing(0); }
    const label = on ? 'Heading up. Switch to north up' : 'North up. Switch to heading up';
    compassBtn.setAttribute('aria-label', label); compassBtn.title = label; compassBtn.setAttribute('aria-pressed', String(on));
    live.textContent = on ? 'Map follows your direction.' : 'North is up.';
  }

  function fail(message, retry) {
    state = 'error';
    top.replaceChildren(h('p', { class: 'ev-nav-status', text: message || 'Couldn’t plan that route right now.' }));
    bottom.replaceChildren(h('div', { class: 'ev-actions' }, retry ? h('button', { type: 'button', class: 'btn btn-primary', 'data-no-icon': '', onclick: retry }, icon('route', 16), 'Try again') : null, gmaps(), h('button', { type: 'button', class: 'btn btn-secondary', 'data-no-icon': '', onclick: () => close() }, icon('x', 16), 'Close')));
  }

  /* The dive: start high above the map, fall onto the venue, then settle on the route. */
  function dive() {
    if (reduced()) { map.setView(dest, 15, { animate: false }); root.classList.add('landed'); return Promise.resolve(); }
    map.setView(dest, 6, { animate: false });
    return new Promise((resolve) => {
      let done = false; const land = () => { if (done) return; done = true; root.classList.add('landed'); resolve(); };
      setTimeout(() => { if (closed) return land(); map.once('moveend', land); map.flyTo(dest, 15, { duration: 2.4, easeLinearity: .08 }); }, 420);
      setTimeout(land, 4600);
    });
  }

  const incidentIcon = (kind) => (kind === 'closure' ? 'x' : 'pin');
  function use(r) { route = r; cum = pathLengths(r.path); stepAt = stepPositions(r, cum); incAt = incidentPositions(r, cum); }

  function draw() {
    layer?.remove(); incEls = [];
    const parts = [];
    // Other ways to go, drawn quietly under the chosen one. Tap one to pick it.
    if (state !== 'navigating') options.forEach((o, i) => { if (o !== route) parts.push(L.polyline(o.path, { className: 'ev-route-alt', interactive: true, bubblingMouseEvents: false }).on('click', () => pickRoute(i))); });
    const line = L.polyline(route.path, { className: 'ev-route-line', interactive: false });
    parts.push(line);
    for (const t of route.traffic ?? []) parts.push(L.polyline(route.path.slice(t.from, t.to + 1), { className: `ev-traffic ev-traffic-${t.level}`, interactive: false }));
    for (const x of route.incidents ?? []) if (x.shape) parts.push(L.polyline(x.shape, { className: `ev-traffic ev-traffic-${x.kind === 'closure' ? 4 : x.level}`, interactive: false }));
    (route.incidents ?? []).forEach((x, i) => {
      const label = h('span', { class: 'ev-inc-label', hidden: true });
      const wrap = h('span', { class: `ev-inc ev-inc-${x.kind}` }, icon(incidentIcon(x.kind), 14), label);
      incEls[i] = { label };
      parts.push(L.marker(x.at, { icon: L.divIcon({ html: wrap, className: 'ev-inc-wrap', iconSize: [26, 26], iconAnchor: [13, 13] }), title: x.text, alt: x.text, keyboard: false })
        .on('click', () => { pinned = pinned === i ? -1 : i; labelIncidents(lastG?.along ?? 0); }));
    });
    if (parkOn && state !== 'navigating') parks.forEach((x) => parts.push(L.marker(x.at, { icon: L.divIcon({ html: h('span', { class: 'ev-park', text: 'P' }), className: 'ev-park-wrap', iconSize: [26, 26], iconAnchor: [13, 13] }), title: `${x.name}, ${formatDistance(x.meters)} from the venue`, alt: x.name, keyboard: false })));
    parts.push(L.circleMarker(route.path[0], { radius: 7, className: 'ev-route-start', interactive: false }));
    layer = L.layerGroup(parts).addTo(map);
    labelIncidents(lastG?.along ?? 0);
    return line;
  }

  /** The next incident ahead gets a label with how far away it is and how long it costs. Tap any pin to see its own. */
  const nextIncident = (along) => { let best = -1; (route.incidents ?? []).forEach((x, i) => { if (incAt[i] - along > -20 && (best < 0 || incAt[i] < incAt[best])) best = i; }); return best; };
  const incidentLine = (x, i, along) => `${x.text} · ${formatDistance(Math.max(0, incAt[i] - along))}${x.delaySeconds >= 60 ? ` · +${formatDuration(x.delaySeconds)}` : ''}`;
  function labelIncidents(along) {
    const next = nextIncident(along);
    incEls.forEach((el, i) => { const on = i === next || i === pinned; el.label.hidden = !on; if (on) el.label.textContent = incidentLine(route.incidents[i], i, along); });
  }

  /* Parking is asked for only when tapped. It shows where parking is, not whether there is space. */
  async function toggleParking() {
    if (parkOn) { parkOn = false; draw(); preview(); return; }
    parkBusy = true; preview();
    try {
      parks = (await request('/api/events', 'POST', { action: 'parking', slug: event.slug }))?.places ?? [];
      parkOn = true;
      if (parks.length) map.fitBounds(L.latLngBounds([dest, ...parks.map((x) => x.at)]), { paddingTopLeft: [40, 110], paddingBottomRight: [40, 260], maxZoom: 17, animate: !reduced() });
    } catch (error) { live.textContent = error?.message || 'Couldn’t look up parking.'; parkOn = false; }
    parkBusy = false; draw(); preview();
  }

  function pickRoute(i) {
    if (state !== 'preview' || !options[i] || options[i] === route) return;
    use(options[i]); pinned = -1; const line = draw();
    map.fitBounds(line.getBounds(), { paddingTopLeft: [40, 110], paddingBottomRight: [40, 260], maxZoom: 16, animate: !reduced() });
    preview();
  }
  function youAt(pos) {
    if (!you) you = L.circleMarker(pos, { radius: 9, className: 'ev-nav-you', interactive: false }).addTo(map); else you.setLatLng(pos);
  }

  async function plan() {
    busy = true; status('Planning your route…');
    try {
      const out = await ask();
      if (closed) return;
      parks = []; parkOn = false; options = [out, ...(out.alternatives ?? []).map((a) => ({ mode: out.mode, estimate: out.estimate, ...a }))]; use(out); lastStep = -1; offCount = 0; pinned = -1; lastG = null;
      state = 'preview'; const line = draw(); youAt(from);
      await flight;
      if (closed) return;
      map.once('moveend', () => { if (!closed && state === 'preview') draw(); });
      map.fitBounds(line.getBounds(), { paddingTopLeft: [40, 110], paddingBottomRight: [40, 230], maxZoom: 16, animate: !reduced() });
      preview();
    } catch (error) { if (!closed) fail(error?.message); } finally { busy = false; }
  }

  function preview() {
    state = 'preview';
    top.replaceChildren(h('div', { class: 'ev-nav-sum' }, h('strong', { text: `${formatDistance(route.meters)} · ${formatDuration(route.seconds)}` }), h('small', { text: `Arrive ${clock(Date.now() + route.seconds * 1000)} · ${event.title}` }),
        (() => { const lv = leaveText(route.leave); return lv ? h('small', { class: 'ev-nav-leave', title: lv.detail, text: lv.headline + ' · ' + lv.detail }) : null; })(),
        route.live ? h('small', { class: route.delaySeconds >= 60 ? 'ev-nav-delay' : 'ev-nav-clear', text: route.delaySeconds >= 60 ? `${formatDuration(route.delaySeconds)} added by traffic` : 'Live traffic: no major delays' }) : null),
      h('div', { class: 'ev-route-modes', role: 'group', 'aria-label': 'Travel mode' }, ...MODES.map(([key, ic, label]) => h('button', {
        type: 'button', class: 'btn btn-secondary ev-ib', 'aria-label': label, title: label, 'aria-pressed': String(key === mode), 'data-no-icon': '',
        onclick: () => { if (key !== mode && !busy) { mode = key; plan(); } } }, icon(ic, 18)))));
    const steps = route.steps.length ? h('details', { class: 'ev-route-steps' }, h('summary', { text: `Turn by turn (${route.steps.length} steps)` }),
      h('ol', {}, ...route.steps.map((s) => h('li', {}, h('span', { text: s.text }), s.meters ? h('small', { text: ' ' + formatDistance(s.meters) }) : null)))) : null;
    const inc = route.incidents?.length ? h('details', { class: 'ev-route-steps' }, h('summary', { text: `${route.incidents.length} ${route.incidents.length === 1 ? 'incident' : 'incidents'} on this route` }),
      h('ul', { class: 'ev-inc-list' }, ...route.incidents.map((x) => h('li', {}, h('span', { text: x.text + (x.road ? ' · ' + x.road : '') }), x.delaySeconds >= 60 ? h('small', { text: ' +' + formatDuration(x.delaySeconds) }) : null)))) : null;
    const parkBtn = route.live ? h('button', { type: 'button', class: 'btn btn-secondary', 'aria-pressed': String(parkOn), disabled: parkBusy, 'data-no-icon': '', onclick: toggleParking }, h('b', { class: 'ev-park-b', text: 'P' }), parkOn ? 'Hide parking' : 'Parking nearby') : null;
    const parkList = parkOn && parks.length ? h('ul', { class: 'ev-inc-list' }, ...parks.map((x) => h('li', {}, h('span', { text: x.name }), h('small', { text: ' · ' + formatDistance(x.meters) + ' from the venue' })))) : parkOn && !parkBusy ? h('p', { class: 'ev-note', text: 'No parking found within 700 m of the venue.' }) : null;
    const choices = options.length > 1 ? h('div', { class: 'ev-opts', role: 'group', 'aria-label': 'Route options' }, ...options.map((o, i) => h('button', {
      type: 'button', class: 'ev-opt', 'aria-pressed': String(o === route), 'data-no-icon': '', onclick: () => pickRoute(i) },
      h('b', { text: formatDuration(o.seconds) }),
      h('small', { text: (i === 0 ? 'Fastest' : '+' + formatDuration(o.seconds - options[0].seconds)) + ' · ' + formatDistance(o.meters) }),
      h('small', { text: o.via ? 'via ' + o.via : 'main roads' })))) : null;
    bottom.replaceChildren(...[choices, h('button', { type: 'button', class: 'btn btn-primary ev-nav-start', 'data-no-icon': '', onclick: begin }, icon('route', 18), 'Start'),
      h('p', { class: 'ev-note', text: route.estimate }), inc, steps, parkList, h('div', { class: 'ev-actions' }, parkBtn, gmaps())].filter(Boolean));
    bottom.querySelector('.ev-nav-start')?.focus({ preventScroll: true });
  }

  async function begin() {
    state = 'navigating'; following = true; recenter.hidden = true; fixes = []; speed = null; reroutes = 0; options = [route]; draw();
    compassBtn.hidden = false; tiltBtn.hidden = false; bearing = routeBearing(route.path, cum, 0); rot = bearing; setHeadingUp(true);
    try { wake = await navigator.wakeLock?.request('screen'); } catch { wake = null; }
    map.flyTo(from, 17, { duration: reduced() ? 0 : 1 });
    document.addEventListener('visibilitychange', onVisible);
    if (route.live) refresh = setInterval(refreshTraffic, 180_000);
    watch = navigator.geolocation.watchPosition(onFix, () => { live.textContent = 'Your location is not updating.'; }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 });
    said = new Set(); speak(route.steps[0] ? `Starting route. ${route.steps[0].text}` : 'Starting route.');
    renderNav(progress(route, cum, stepAt, from));
  }

  function onFix(p) {
    if (state !== 'navigating' || closed) return;
    weak = !acceptFix(from, p.coords.accuracy);
    if (weak) { if (lastG) renderNav(lastG); return; }
    from = [p.coords.latitude, p.coords.longitude]; youAt(from);
    fixes.push({ t: Date.now(), lat: from[0], lon: from[1] }); if (fixes.length > 40) fixes.shift();
    speed = recentSpeed(fixes, Date.now()) ?? (p.coords.speed > 0 ? p.coords.speed : null);
    const g = lastG = progress(route, cum, stepAt, from);
    offCount = g.offRoute ? offCount + 1 : 0;
    if (g.arrived) return arrive();
    const heading = !g.offRoute ? routeBearing(route.path, cum, g.along) : (p.coords.heading >= 0 && (p.coords.speed ?? 0) > 1.5 ? p.coords.heading : null);
    if (heading != null) setBearing(heading);
    if (offCount >= 3 && !busy && reroutes < 5 && Date.now() - lastReroute > 30_000) replan();
    renderNav(g);
    if (following) map.panTo(from, { animate: !reduced() });
  }

  function renderNav(g) {
    const s = route.steps[g.step + 1] ?? route.steps[g.step];
    if (offCount === 3) speak('You are off the route.');
    if (offCount >= 3) {
      top.replaceChildren(h('div', { class: 'ev-nav-turn' }, icon('route', 28), h('div', {}, h('strong', { text: 'You’re off the route' }), h('small', { text: 'Plan a new route from where you are.' }))));
      bottom.replaceChildren(h('div', { class: 'ev-actions' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-no-icon': '', disabled: busy, onclick: replan }, icon('route', 16), 'Reroute'), endBtn()));
      return;
    }
    const ni = nextIncident(g.along), nx = ni >= 0 && incAt[ni] - g.along < 10_000 ? route.incidents[ni] : null;
    top.replaceChildren(h('div', { class: 'ev-nav-topin' }, h('div', { class: 'ev-nav-turn' }, icon(turnIcon(s?.text), 28), h('div', {}, h('strong', { text: s?.text ?? 'Follow the route' }), h('small', { text: 'In ' + formatDistance(g.toNext) }))),
      nx ? h('p', { class: `ev-nav-alert ev-nav-alert-${nx.kind}` }, icon(incidentIcon(nx.kind), 16), incidentLine(nx, ni, g.along)) : null));
    labelIncidents(g.along);
    bottom.replaceChildren(h('div', { class: 'ev-nav-sum' }, h('strong', { text: `${formatDistance(g.metersLeft)} · ${formatDuration(liveSeconds(g, speed))} left` }), h('small', { text: `Arrive ${clock(Date.now() + liveSeconds(g, speed) * 1000)}` + (route.live && route.delaySeconds >= 60 ? ` · ${formatDuration(route.delaySeconds)} traffic delay` : '') }), h('small', { text: weak ? 'GPS signal is weak. Waiting for a better fix.' : speed ? 'Updated from your speed. ' + route.estimate : route.estimate })),
      h('div', { class: 'ev-actions' }, endBtn(), gmaps()));
    if (g.step !== lastStep) { lastStep = g.step; live.textContent = s?.text ?? ''; }
    if (state === 'navigating') {
      for (const line of duePrompts(route, g, said, mode, speed)) speak(line);
      for (const x of dueIncidents(route, incAt, g.along, said, speed)) { const line = `${x.text} in ${spokenDistance(x.ahead)}.`; live.textContent = line; speak(line); }
    }
  }
  const endBtn = () => h('button', { type: 'button', class: 'btn btn-secondary', 'data-no-icon': '', onclick: () => close() }, icon('x', 16), 'End');

  function swap(out) {
    options = [out]; use(out); said = new Set(); lastStep = -1; offCount = 0; pinned = -1;
    draw(); lastG = progress(route, cum, stepAt, from); renderNav(lastG);
  }
  const ask = () => request('/api/events', 'POST', { action: 'route', slug: event.slug, from: toPoint(from), mode });

  /* A new route from where you are, swapped in without leaving the navigation view. */
  async function replan() {
    if (busy || state !== 'navigating') return;
    busy = true; lastReroute = Date.now(); reroutes++;
    live.textContent = 'Finding a new route.'; speak('Finding a new route.');
    if (lastG) renderNav(lastG);
    try {
      const out = await ask();
      if (closed || state !== 'navigating') return;
      swap(out); live.textContent = 'Route updated.'; speak('Route updated.');
    } catch { live.textContent = 'Couldn’t find a new route. Keep following the map.'; } finally { busy = false; if (lastG && !closed && state === 'navigating') renderNav(lastG); }
  }

  /* With live traffic, ask again every few minutes: the delay and the coloured stretches stay current, and a clearly faster way is taken. */
  async function refreshTraffic() {
    if (busy || state !== 'navigating' || !route?.live || !lastG || lastG.offRoute || document.visibilityState !== 'visible') return;
    busy = true;
    try {
      const before = liveSeconds(lastG, speed), out = await ask();
      if (closed || state !== 'navigating') return;
      const saved = Math.round((before - out.seconds) / 60);
      swap(out);
      if (saved >= 3) { live.textContent = `Faster route found, saving ${saved} minutes.`; speak(`Faster route found, saving ${saved} minutes.`); }
    } catch { /* keep the current route and try again at the next refresh */ } finally { busy = false; }
  }

  function arrive() {
    state = 'arrived'; stopWatch();
    top.replaceChildren(h('div', { class: 'ev-nav-turn' }, icon('pin', 28), h('div', {}, h('strong', { text: 'You’ve arrived' }), h('small', { text: event.title }))));
    bottom.replaceChildren(h('div', { class: 'ev-actions' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-no-icon': '', onclick: () => close() }, 'Done')));
    live.textContent = 'You have arrived.'; speak('You have arrived.');
  }

  /* Wake locks end when the page is hidden, and a phone can sleep the GPS. On return, ask for both again and catch up at once. */
  async function onVisible() {
    if (document.visibilityState !== 'visible' || state !== 'navigating' || closed) return;
    try { wake = await navigator.wakeLock?.request('screen'); } catch { wake = null; }
    navigator.geolocation.getCurrentPosition(onFix, () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 10_000 });
  }

  function stopWatch() {
    document.removeEventListener('visibilitychange', onVisible); clearInterval(refresh); refresh = null;
    if (watch != null) navigator.geolocation.clearWatch(watch); watch = null;
    try { wake?.release(); } catch { /* the lock may already be gone */ } wake = null;
  }

  function close() {
    if (closed) return; closed = true;
    removeEventListener('resize', sizeStage); stopWatch(); if (canSpeak) try { speechSynthesis.cancel(); } catch { /* ignore */ }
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
  map = L.map(canvas, { zoomControl: false, attributionControl: false, zoomAnimation: !reduced(), fadeAnimation: !reduced(), maxZoom: 19, minZoom: 2, worldCopyJump: true });
  sizeStage(); addEventListener('resize', sizeStage);
  L.tileLayer(TILES, { maxZoom: 19, keepBuffer: 1, updateInterval: 500, referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(map);
  L.marker(dest, { icon: L.divIcon({ html: h('div', { class: 'ev-mk sel' }, icon('pin', 20)), className: 'ev-mk-wrap', iconSize: [44, 44], iconAnchor: [22, 22] }), interactive: false, keyboard: false }).addTo(map);
  map.on('dragstart', () => { if (state === 'navigating') { following = false; recenter.hidden = false; } });
  document.addEventListener('keydown', keys, true);
  signal?.addEventListener('abort', close, { once: true });
  map.setView(dest, reduced() ? 15 : 3, { animate: false });
  if (reduced()) root.classList.add('open'); else requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
  closeBtn.focus({ preventScroll: true });

  flight = dive();
  function locate() {
    status('Finding your location…'); busy = false;
    here().then((pos) => { from = pos; youAt(pos); return plan(); }, (e) => fail(e.message, locate));
  }
  locate();
  return close;
}
