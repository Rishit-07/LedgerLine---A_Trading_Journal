/* The night globe for Discover. Drag to turn it, pins are real buttons (44px, keyboard reachable), and the page also keeps a plain list
   for screen readers. City level pins only. Motion is GSAP and stops for people who prefer reduced motion. */
import landUrl from './land-110m.json?url';
import { landPath, prepareLand, graticulePath, makeProjection, subsolar, sunVector, nightOpacity, projectCityRoutes } from './globe-core.js';
import { gsap, calm, dropPins, pulseRing } from './motion.js';
import { h } from './ui.js';
import { myEventCityRoutes } from './discover-filters.js';

const NS = 'http://www.w3.org/2000/svg';
let landPromise, graphId = 0;
const loadLand = () => (landPromise ??= fetch(landUrl).then((r) => { if (!r.ok) throw Error('land'); return r.json(); }).then(prepareLand).catch((e) => { landPromise = undefined; throw e; }));
const svg = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };

/** events: [{ slug, title, city, pin:{lat,lon} }]. onSelect(slug) fires on a pin press. */
export function mountGlobe(root, { onSelect }) {
  const initial = { lon: 48, lat: 17 };
  const view = { ...initial };
  let land = null, mapCities = [], routes = [], pins = [], selected = null, stopPulse = () => {}, drag = null, auto = !calm(), destroyed = false, spin, inView = true;
  let clock = Date.now(), sun = subsolar(new Date(clock));
  const stamp = 'ev-world-' + ++graphId;
  const clipId = stamp + '-clip';

  const sphere = h('div', { class: 'ev-sphere', role: 'group', tabindex: 0,
    'aria-label': 'Globe of in-person events. Drag or use the arrow keys to turn it. Home resets the view.' });
  const stars = h('div', { class: 'ev-stars', 'aria-hidden': 'true' });
  const head = h('div', { class: 'ev-world-head' },
    h('strong', { text: 'World map' }), h('span', { class: 'ev-world-light', text: 'Live daylight', title: 'Daylight and twilight follow the current sun position' }));
  const canvas = svg('svg', { viewBox: '-1000 -1000 2000 2000', class: 'ev-globe-svg', 'aria-hidden': 'true', focusable: 'false' });
  const defs = svg('defs', {});
  const clip = svg('clipPath', { id: clipId }); clip.append(svg('circle', { r: 1000 })); defs.append(clip);
  const grat = svg('path', { class: 'ev-grat', fill: 'none' });
  const landEl = svg('path', { class: 'ev-land' });
  const arcEl = svg('path', { class: 'ev-globe-connections', fill: 'none' });
  const g = svg('g', { 'clip-path': 'url(#' + clipId + ')' }); g.append(landEl, grat, arcEl);
  canvas.append(defs, g);
  const resolution = 96;
  const shade = h('canvas', { class: 'ev-world-shade', width: resolution, height: resolution, 'aria-hidden': 'true' });
  const ctx = shade.getContext('2d');
  const pixels = ctx?.createImageData(resolution, resolution);
  const screen = new Float32Array(resolution * resolution * 3);
  for (let i = 0; i < resolution * resolution; i++) {
    const x = 2 * ((i % resolution + 0.5) / resolution) - 1;
    const y = 1 - 2 * ((Math.floor(i / resolution) + 0.5) / resolution);
    const depth = 1 - x*x - y*y;
    screen.set([x, y, depth < 0 ? -1 : Math.sqrt(depth)], 3 * i);
    if (pixels) { pixels.data[i*4] = 1; pixels.data[i*4+1] = 9; pixels.data[i*4+2] = 25; }
  }
  const layer = h('div', { class: 'ev-pin-layer' });
  const tag = h('div', { class: 'ev-gtag', 'aria-hidden': 'true', hidden: true });
  sphere.append(canvas, shade, h('div', { class: 'ev-world-lens', 'aria-hidden': 'true' }), layer, tag);
  const spinButton = h('button', { type: 'button', class: 'ev-gbtn', 'aria-pressed': String(auto), onclick: () => { auto = !auto; spinButton.setAttribute('aria-pressed', String(auto)); spinButton.textContent = auto ? 'Pause spin' : 'Resume spin'; } }, auto ? 'Pause spin' : 'Resume spin');
  const resetButton = h('button', { type: 'button', class: 'ev-gbtn', onclick: () => turnTo(initial.lon, initial.lat) }, 'Reset view');
  const tools = h('div', { class: 'ev-globe-tools' }, calm() ? null : spinButton, resetButton);
  root.replaceChildren(stars, head, sphere, tools);
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; }) : null;
  observer?.observe(root);

  function render() {
    if (destroyed) return;
    if (land) landEl.setAttribute('d', landPath(land, view));
    grat.setAttribute('d', graticulePath(view, 45));
    arcEl.setAttribute('d', projectCityRoutes(routes, view));
    const now = Date.now();
    if (now - clock > 60000) { clock = now; sun = subsolar(new Date(now)); }
    if (pixels) {
      const [sx, sy, sz] = sunVector(view, sun);
      for (let i = 0; i < resolution * resolution; i++) {
        const j = 3 * i, z = screen[j + 2];
        pixels.data[4 * i + 3] = z < 0 ? 0 : Math.round(255 * nightOpacity(screen[j] * sx + screen[j+1] * sy + z * sz));
      }
      ctx.putImageData(pixels, 0, 0);
    }
    const { project } = makeProjection(view.lon, view.lat);
    for (const p of pins) {
      const r = project(p.lon, p.lat);
      p.el.style.left = (50 + r.x * 50) + '%';
      p.el.style.top = (50 + r.y * 50) + '%';
      const show = r.visible;
      if (show !== p.shown) { p.shown = show; p.el.style.visibility = show ? 'visible' : 'hidden'; p.el.tabIndex = show ? 0 : -1; p.el.setAttribute('aria-hidden', show ? 'false' : 'true'); }
    }
  }

  function setPins(events) {
    mapCities = Array.from(events);
    routes = myEventCityRoutes(mapCities, selected);
    layer.replaceChildren(); pins = []; stopPulse();
    for (const e of mapCities) {
      if (!e.pin) continue;
      const ring = h('b', { class: 'ev-ring' });
      const dot = h('i');
      const count = e.events?.length ?? 0;
      const badge = count > 1 ? h('em', { class: 'ev-pin-n', 'aria-hidden': 'true', text: count > 9 ? '9+' : String(count) }) : null;
      const el = h('button', { type: 'button', class: 'ev-pin', 'data-schedule': e.mine ? 'mine' : 'discover',
        'aria-label': (e.events ? e.title : `${e.title}, ${e.city}`) + (e.mine ? ', on your schedule' : ''), 'data-slug': e.slug, 'aria-pressed': 'false', onclick: () => onSelect(e.slug), onmouseenter: () => showTag(e), onfocus: () => showTag(e), onmouseleave: () => { tag.hidden = true; }, onblur: () => { tag.hidden = true; } }, ring, dot, badge);
      layer.append(el);
      pins.push({ slug: e.slug, lat: e.pin.lat, lon: e.pin.lon, el, ring, title: e.title, city: e.city, shown: true });
    }
    render();
    dropPins(pins.map((p) => p.el));
    if (selected) select(selected, { turn: false });
  }
  function showTag(e) {
    const p = pins.find((x) => x.slug === e.slug); if (!p) return;
    const n = e.events?.length ?? 0;
    tag.textContent = n > 1 ? `${e.city} · ${n} events` : e.city; tag.hidden = false;
    tag.style.left = p.el.style.left; tag.style.top = p.el.style.top;
  }

  /** Marks one pin and, unless told otherwise, turns the globe to face it. */
  function select(slug, { turn = true } = {}) {
    selected = slug; stopPulse();
    routes = myEventCityRoutes(mapCities, slug);
    arcEl.setAttribute('d', projectCityRoutes(routes, view));
    for (const p of pins) {
      p.el.classList.toggle('sel', p.slug === slug);
      p.el.setAttribute('aria-pressed', String(p.slug === slug));
    }
    const p = pins.find((x) => x.slug === slug);
    if (!p) return;
    stopPulse = pulseRing(p.ring);
    if (turn) turnTo(p.lon, p.lat * 0.8);
  }
  function turnTo(lon, lat) {
    auto = false;
    let d = ((lon - view.lon + 540) % 360) - 180;
    const to = { lon: view.lon + d, lat: Math.max(-55, Math.min(65, lat)) };
    if (calm()) { Object.assign(view, to); render(); return; }
    gsap.killTweensOf(view);
    gsap.to(view, { ...to, duration: 1.4, ease: 'power3.inOut', onUpdate: render });
  }

  // Turning by hand: drag with inertia. Reduced motion keeps dragging but not the glide.
  sphere.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest('.ev-pin') || !ev.isPrimary) return;
    sphere.setPointerCapture(ev.pointerId); auto = false; gsap.killTweensOf(view);
    drag = { x: ev.clientX, y: ev.clientY, vx: 0, vy: 0, t: performance.now() };
  });
  sphere.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const k = 120 / sphere.clientWidth, dx = ev.clientX - drag.x, dy = ev.clientY - drag.y, now = performance.now(), dt = Math.max(1, now - drag.t);
    view.lon -= dx * k; view.lat = Math.max(-70, Math.min(70, view.lat + dy * k));
    drag.vx = (-dx * k) / dt; drag.vy = (dy * k) / dt; drag.x = ev.clientX; drag.y = ev.clientY; drag.t = now;
    render();
  });
  const release = () => {
    if (!drag) return;
    const { vx, vy } = drag; drag = null;
    if (calm()) return;
    gsap.to(view, { lon: view.lon + vx * 500, lat: Math.max(-70, Math.min(70, view.lat + vy * 500)), duration: 1.6, ease: 'power3.out', onUpdate: render });
  };
  sphere.addEventListener('pointerup', release); sphere.addEventListener('pointercancel', release);

  // A slow idle turn that gives way to any touch.
  sphere.addEventListener('keydown', (ev) => {
    if (ev.target !== sphere) return;
    const step = 15;
    const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (ev.key === 'Home') { ev.preventDefault(); turnTo(initial.lon, initial.lat); }
    else if (keys[ev.key]) { ev.preventDefault(); turnTo(view.lon + keys[ev.key][0], view.lat + keys[ev.key][1]); }
  });
  if (!calm()) {
    let lastFrame = 0;
    spin = (_, delta) => {
      if (!auto || drag || !inView || document.hidden || sphere.matches(':hover, :focus-within')) return;
      lastFrame += delta;
      if (lastFrame < 34) return;
      view.lon += 0.0038 * Math.min(lastFrame, 66);
      lastFrame = 0; render();
    };
    gsap.ticker.add(spin);
  }
  const reveal = () => gsap.fromTo(sphere, { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 1.1, ease: 'expo.out', clearProps: 'transform' });
  if (!calm()) reveal();
  loadLand().then((l) => { land = l; render(); }).catch(() => { root.dataset.landFailed = ''; });
  render();

  return {
    setPins, select, resume() { auto = !calm(); },
    destroy() { destroyed = true; observer?.disconnect(); stopPulse(); if (spin) gsap.ticker.remove(spin); gsap.killTweensOf(view); },
  };
}
