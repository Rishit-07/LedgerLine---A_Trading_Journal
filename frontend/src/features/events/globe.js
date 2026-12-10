/* The night globe for Discover. Drag to turn it, pins are real buttons (44px, keyboard reachable), and the page also keeps a plain list
   for screen readers. City level pins only. Motion is GSAP and stops for people who prefer reduced motion. */
import landUrl from './land-110m.json?url';
import { landPath, prepareLand, nightPath, graticulePath, makeProjection, subsolar } from './globe-core.js';
import { gsap, calm, dropPins, pulseRing } from './motion.js';
import { h } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
let landPromise;
const loadLand = () => (landPromise ??= fetch(landUrl).then((r) => { if (!r.ok) throw Error('land'); return r.json(); }).catch((e) => { landPromise = undefined; throw e; }));
const svg = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };

/** events: [{ slug, title, city, pin:{lat,lon} }]. onSelect(slug) fires on a pin press. */
export function mountGlobe(root, { onSelect }) {
  const view = { lon: 20, lat: 18 };
  let land = null, pins = [], selected = null, stopPulse = () => {}, drag = null, auto = !calm(), destroyed = false, spin;
  const sun = subsolar();

  const sphere = h('div', { class: 'ev-sphere', role: 'group', 'aria-label': 'Globe of in person events. Drag to turn it. Every event is also in the list.' });
  const stars = h('div', { class: 'ev-stars', 'aria-hidden': 'true' });
  const canvas = svg('svg', { viewBox: '-1000 -1000 2000 2000', class: 'ev-globe-svg', 'aria-hidden': 'true', focusable: 'false' });
  const defs = svg('defs', {});
  const clip = svg('clipPath', { id: 'ev-clip' }); clip.append(svg('circle', { r: 1000 })); defs.append(clip);
  const grat = svg('path', { class: 'ev-grat', fill: 'none' });
  const landEl = svg('path', { class: 'ev-land' });
  const nightEl = svg('path', { class: 'ev-night' });
  const g = svg('g', { 'clip-path': 'url(#ev-clip)' }); g.append(grat, landEl, nightEl);
  canvas.append(defs, g);
  const layer = h('div', { class: 'ev-pin-layer' });
  const tag = h('div', { class: 'ev-gtag', 'aria-hidden': 'true', hidden: true });
  sphere.append(canvas, layer, tag);
  root.replaceChildren(stars, sphere);

  function render() {
    if (destroyed) return;
    if (land) landEl.setAttribute('d', landPath(land, view));
    grat.setAttribute('d', graticulePath(view));
    nightEl.setAttribute('d', nightPath(view, sun));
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
    layer.replaceChildren(); pins = []; stopPulse();
    for (const e of events) {
      if (!e.pin) continue;
      const ring = h('b', { class: 'ev-ring' });
      const dot = h('i');
      const el = h('button', { type: 'button', class: 'ev-pin', 'aria-label': `${e.title}, ${e.city}`, 'data-slug': e.slug, onclick: () => onSelect(e.slug), onmouseenter: () => showTag(e), onfocus: () => showTag(e), onmouseleave: () => { tag.hidden = true; }, onblur: () => { tag.hidden = true; } }, ring, dot);
      layer.append(el);
      pins.push({ slug: e.slug, lat: e.pin.lat, lon: e.pin.lon, el, ring, title: e.title, city: e.city, shown: true });
    }
    render();
    dropPins(pins.map((p) => p.el));
    if (selected) select(selected, { turn: false });
  }
  function showTag(e) {
    const p = pins.find((x) => x.slug === e.slug); if (!p) return;
    tag.textContent = e.city; tag.hidden = false;
    tag.style.left = p.el.style.left; tag.style.top = p.el.style.top;
  }

  /** Marks one pin and, unless told otherwise, turns the globe to face it. */
  function select(slug, { turn = true } = {}) {
    selected = slug; stopPulse();
    for (const p of pins) p.el.classList.toggle('sel', p.slug === slug);
    const p = pins.find((x) => x.slug === slug);
    if (!p) return;
    stopPulse = pulseRing(p.ring);
    if (turn) turnTo(p.lon, p.lat);
  }
  function turnTo(lon, lat) {
    auto = false;
    let d = ((lon - view.lon + 540) % 360) - 180;
    const to = { lon: view.lon + d, lat: Math.max(-55, Math.min(55, lat * 0.8)) };
    if (calm()) { Object.assign(view, to); render(); return; }
    gsap.killTweensOf(view);
    gsap.to(view, { ...to, duration: 1.4, ease: 'power3.inOut', onUpdate: render });
  }

  // Turning by hand: drag with inertia. Reduced motion keeps dragging but not the glide.
  sphere.addEventListener('pointerdown', (ev) => {
    if (ev.target.closest('.ev-pin')) return;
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
  if (!calm()) {
    spin = () => { if (auto && !drag && !document.hidden) { view.lon += 0.06; render(); } };
    gsap.ticker.add(spin);
  }
  const reveal = () => gsap.fromTo(sphere, { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 1.1, ease: 'expo.out', clearProps: 'transform' });
  if (!calm()) reveal();
  loadLand().then((l) => { land = prepareLand(l); render(); }).catch(() => { root.dataset.landFailed = ''; });
  render();

  return {
    setPins, select, resume() { auto = !calm(); },
    destroy() { destroyed = true; stopPulse(); if (spin) gsap.ticker.remove(spin); gsap.killTweensOf(view); },
  };
}
