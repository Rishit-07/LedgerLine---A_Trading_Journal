/* Motion for Events, all through GSAP. Every helper does nothing but set the end state when the person prefers reduced motion. */
import { gsap } from 'gsap';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clear = { clearProps: 'transform,opacity,visibility' };

/** Children rise in one after another. */
export function revealList(parent, selector = ':scope > *', { y = 18, stagger = 0.06, delay = 0 } = {}) {
  const items = [...parent.querySelectorAll(selector)];
  if (calm() || !items.length) return;
  gsap.from(items, { y, opacity: 0, duration: 0.65, ease: 'power3.out', stagger: { each: stagger, from: 'start' }, delay, ...clear });
}

/** A card or panel arriving: lifts, fades and settles, with an optional soft scale. */
export function arrive(el, { y = 22, scale = 0.985, delay = 0 } = {}) {
  if (calm()) return;
  gsap.from(el, { y, scale, opacity: 0, duration: 0.7, ease: 'expo.out', delay, ...clear });
}

/** Swap content with a short fade and rise so a change of tab or filter never snaps. */
export function swap(el, change) {
  if (calm()) { change(); return; }
  gsap.to(el, { opacity: 0, y: -6, duration: 0.14, ease: 'power1.in', onComplete: () => { change(); gsap.fromTo(el, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.38, ease: 'power3.out', ...clear }); } });
}

/** A number counting up to its value. */
export function countUp(el, to, { duration = 0.9, format = (n) => String(Math.round(n)) } = {}) {
  if (calm() || !Number.isFinite(to)) { el.textContent = format(to); return; }
  const state = { n: 0 };
  gsap.to(state, { n: to, duration, ease: 'power2.out', onUpdate: () => { el.textContent = format(state.n); } });
}

/** The sliding highlight behind a row of tabs. */
export function slidePill(pill, target, { first = false } = {}) {
  const x = target.offsetLeft, w = target.offsetWidth;
  if (calm() || first) gsap.set(pill, { x, width: w });
  else gsap.to(pill, { x, width: w, duration: 0.5, ease: 'back.out(1.4)' });
}

/** A small burst of light dots from a button: the moment of saying yes. */
export function burst(origin, { count = 14, colors = ['#ffd166', '#fff6d8', '#8c9cff'] } = {}) {
  if (calm() || !origin?.isConnected) return;
  const box = origin.getBoundingClientRect();
  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:9999';
  document.body.append(layer);
  const dots = Array.from({ length: count }, (_, i) => {
    const d = document.createElement('i');
    d.style.cssText = `position:absolute;left:${box.left + box.width / 2}px;top:${box.top + box.height / 2}px;width:${6 + (i % 3) * 2}px;height:${6 + (i % 3) * 2}px;border-radius:50%;background:${colors[i % colors.length]};box-shadow:0 0 10px ${colors[i % colors.length]}`;
    layer.append(d);
    return d;
  });
  gsap.to(dots, {
    x: () => gsap.utils.random(-120, 120), y: () => gsap.utils.random(-130, 40), scale: () => gsap.utils.random(0.4, 1.3), opacity: 0,
    duration: () => gsap.utils.random(0.7, 1.2), ease: 'power3.out', stagger: 0.012, onComplete: () => layer.remove(),
  });
}

/** The ticket: the card turns up from the side, the code settles, a sheen crosses it once. */
export function ticketReveal(card) {
  if (calm()) return;
  const qr = card.querySelector('[data-qr]'), sheen = card.querySelector('[data-sheen]'), rest = [...card.querySelectorAll('[data-after]')];
  gsap.timeline({ defaults: { ease: 'expo.out' } })
    .from(card, { rotateY: -70, y: 30, opacity: 0, transformPerspective: 900, transformOrigin: '0% 50%', duration: 1.0, ...clear })
    .from(qr, { scale: 0.7, opacity: 0, duration: 0.7, ease: 'back.out(1.6)' }, '-=0.5')
    .from(rest, { y: 10, opacity: 0, stagger: 0.07, duration: 0.5, ...clear }, '-=0.45')
    .fromTo(sheen, { xPercent: -140, opacity: 0.9 }, { xPercent: 260, opacity: 0, duration: 1.1, ease: 'power2.inOut' }, '-=0.6');
}

/** A scan result arriving at the door: green settles in, red shakes once. */
export function scanResult(card, ok) {
  if (calm()) return;
  const tl = gsap.timeline();
  tl.fromTo(card, { y: 18, opacity: 0, scale: 0.97 }, { y: 0, opacity: 1, scale: 1, duration: 0.45, ease: 'back.out(1.8)', ...clear });
  if (!ok) tl.fromTo(card, { x: -8 }, { x: 0, duration: 0.5, ease: 'elastic.out(1,0.35)', ...clear }, 0.1);
  else tl.fromTo(card.querySelector('[data-mark]'), { scale: 0, rotate: -40 }, { scale: 1, rotate: 0, duration: 0.55, ease: 'back.out(2.4)' }, 0.05);
}

/** Pins dropping onto the globe. */
export function dropPins(pins) {
  if (calm() || !pins.length) return;
  gsap.from(pins, { scale: 0, opacity: 0, duration: 0.7, ease: 'back.out(2.4)', stagger: { each: 0.05, from: 'random' }, delay: 0.25, clearProps: 'opacity' });
}

/** The selected pin's slow ring. Returns a function that stops it. */
export function pulseRing(ring) {
  if (calm()) return () => {};
  const t = gsap.fromTo(ring, { scale: 1, opacity: 0.8 }, { scale: 3.2, opacity: 0, duration: 1.8, ease: 'power1.out', repeat: -1 });
  return () => t.kill();
}

/** A press: the control dips and springs back. */
export function press(el) {
  if (calm()) return;
  gsap.fromTo(el, { scale: 0.96 }, { scale: 1, duration: 0.5, ease: 'elastic.out(1,0.45)', clearProps: 'transform' });
}

export { gsap, calm };
