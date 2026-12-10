/* Pendulum section: a glossy Ledgerline tile (Three.js) swings from a cord. The cord is a wiper:
   left of it shows an answer, right of it shows the next question. Drag the tile and let go to throw it.
   Three.js loads only when the section is near the screen. Without WebGL the same physics drives a CSS tile. */

import { isConstrainedConnection } from './network-quality.js';

const PAIRS = [
  { q: 'Only tracking wins?', a: 'Score the process.', href: '#score', hue: '#7fd1ae', text: 'How the score works' },
  { q: 'Won by breaking your rules?', a: 'We count the rules.', href: '#score', hue: '#7db8e8', text: 'How the score works' },
  { q: 'Lost but followed the plan?', a: 'That still counts.', href: '#score', hue: '#a99bea', text: 'How the score works' },
  { q: 'Typing trades in by hand?', a: 'Import them.', href: '#brokers', hue: '#f2a77f', text: 'MetaTrader import' },
  { q: 'Trading alone?', a: 'Bring a friend.', href: '#clubs', hue: '#e6cf6a', text: 'Clubs and mentor spaces' },
  { q: 'Who sees your journal?', a: 'You decide.', href: '#privacy', hue: '#ee94ad', text: 'Privacy and trust' },
  { q: 'Want to start small?', a: 'Start free.', href: '#pricing', hue: '#6fd0d6', text: 'See pricing' },
];
const W0 = 1.7; /* swing speed: sqrt(g / L) */
const DAMP = 0.09;
const LIMIT = 1.5; /* the cord cannot swing past the top rail */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function initPendulum(root = document.querySelector('#pendulum'), { pause, next, upright = false } = {}) {
  if (!root) return;
  const stage = root.querySelector('[data-pd]');
  const layerQ = root.querySelector('[data-pd-q]');
  const layerA = root.querySelector('[data-pd-a]');
  const canvas = root.querySelector('[data-pd-canvas]');
  const grab = root.querySelector('[data-pd-grab]');
  const textQ = layerQ.querySelector('.pd-text');
  const textA = layerA.querySelector('.pd-text');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');

  const openingCord = root.querySelector('.pd-opening-cord');
  const portraitOpening = upright && matchMedia('(max-aspect-ratio: 4/5)');
  let index = 0; /* pair currently shown on the question side */
  const showQuestion = (i) => { textQ.textContent = PAIRS[i].q; layerQ.style.setProperty('--pd-c', PAIRS[i].hue); };
  const showAnswer = (i) => { textA.textContent = PAIRS[i].a; layerA.style.setProperty('--pd-c', PAIRS[(i + 3) % PAIRS.length].hue); };
  showQuestion(0);
  showAnswer(0);
  if (motion.matches && !pause) { root.classList.add('pd-still'); return; }

  let w = 0, h = 0, S = 110, pivotX = 0, pivotY = 0, rope = 0, arcScale = 1;
  let theta = -1.15, omega = 0, grabbed = false;
  const samples = [];
  let visible = false, frame = 0, last = 0, render = null, paused = false;

  function measure() {
    w = stage.clientWidth; h = stage.clientHeight;
    S = clamp(w * 0.13, 84, 150);
    pivotX = w / 2;
    pivotY = 0;
    rope = Math.min(h * 0.74, h - S * 0.9, (w - S * Math.SQRT2) / 2) - S / 2;
    arcScale = 1;
    if (openingCord) {
      S = Math.min(h * .23, portraitOpening?.matches ? clamp(w * .345, 104, 275) : clamp(w * .19, 114, 230));
      const floor = h * .86;
      const safeTop = h * .60 + S / 2;
      let reach = floor;
      const edge = (w - S) / 2 - 12;
      if (w >= 1000 && w / h >= 1.35) {
        // Move the pivot above the visible stage on wide screens. A longer
        // cord gives the same vertical clearance but reaches much farther.
        const drop = Math.max(1, floor - safeTop);
        const desiredSide = (w - S) / 2 - Math.max(40, w * .065);
        reach = Math.max(floor, (desiredSide ** 2 + drop ** 2) / (2 * drop));
        pivotY = floor - reach;
      }
      const lowerArc = Math.sqrt(Math.max(0, reach ** 2 - (safeTop - pivotY) ** 2));
      const sideReach = Math.max(1, Math.min(edge, lowerArc));
      rope = reach - S / 2;
      arcScale = Math.min(1, sideReach / (reach * Math.sin(LIMIT)));
    }
  }
  const visibleAngle = () => arcScale === 1 ? theta : Math.asin(Math.sin(theta) * arcScale);
  const tileAt = (t) => ({ x: pivotX + (rope + S / 2) * Math.sin(t), y: pivotY + (rope + S / 2) * Math.cos(t) });
  const local = (e) => {
    const r = stage.getBoundingClientRect();
    const k = r.width / w || 1;
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  };

  function wipe() {
    const angle = visibleAngle();
    const x = pivotX + (h - pivotY) * Math.tan(angle);
    if (openingCord) {
      stage.style.setProperty('--opening-seam', x + 'px');
      stage.style.setProperty('--opening-seam-top', (pivotX - pivotY * Math.tan(angle)) + 'px');
      // The words can each be fully readable at a turning point even though
      // the longer cord crosses behind their band much closer to the pivot.
      const wordSeam = clamp(.5 + .58 * Math.sin(theta) / Math.sin(.85), 0, 1);
      stage.style.setProperty('--opening-word-seam', (wordSeam * 100) + '%');
    } else {
      layerA.style.clipPath = `polygon(0px 0px, ${pivotX}px 0px, ${x}px ${h}px, 0px ${h}px)`;
      layerQ.style.clipPath = `polygon(${pivotX}px 0px, ${w}px 0px, ${w}px ${h}px, ${x}px ${h}px)`;
    }
    const p = tileAt(angle);
    grab.style.transform = `translate(${p.x - S / 2}px, ${p.y - S / 2}px)` + (upright ? '' : ` rotate(${theta}rad)`);
    grab.style.width = grab.style.height = S + 'px';
    if (openingCord) {
      openingCord.style.setProperty('--opening-pivot', pivotY + 'px');
      openingCord.style.setProperty('--opening-rope', (upright ? rope + S / 2 : rope) + 'px');
      openingCord.style.setProperty('--opening-angle', -angle + 'rad');
    }
  }

  function step(dt) {
    const n = 4, d = dt / n;
    for (let i = 0; i < n; i++) {
      const before = omega;
      omega += (-W0 * W0 * Math.sin(theta) - DAMP * omega) * d;
      theta += omega * d;
      if (Math.abs(theta) > LIMIT) { theta = Math.sign(theta) * LIMIT; omega *= -0.45; }
      /* keep the swing alive like a clock so the headline never settles into a split */
      const energy = 0.5 * omega * omega + W0 * W0 * (1 - Math.cos(theta));
      if (energy < 1.75) omega += Math.sign(omega || 1) * 0.7 * d;
      if (before > 0 && omega <= 0) { index = (index + 1) % PAIRS.length; showQuestion(index); } /* right end: the question side is hidden */
      if (before < 0 && omega >= 0) showAnswer(index); /* left end: the answer side is hidden */
    }
  }

  grab.addEventListener('pointerdown', (e) => {
    if (paused || motion.matches) return;
    grabbed = true; omega = 0; samples.length = 0;
    grab.setPointerCapture(e.pointerId);
    grab.classList.add('pd-held');
    e.preventDefault();
  });
  grab.addEventListener('pointermove', (e) => {
    if (!grabbed) return;
    const p = local(e);
    const angle = Math.atan2(p.x - pivotX, Math.max(8, p.y - pivotY));
    theta = arcScale === 1 ? clamp(angle, -LIMIT, LIMIT)
      : Math.asin(clamp(Math.sin(angle) / arcScale, -Math.sin(LIMIT), Math.sin(LIMIT)));
    samples.push({ t: performance.now(), theta });
    if (samples.length > 6) samples.shift();
  });
  const release = () => {
    if (!grabbed) return;
    grabbed = false;
    grab.classList.remove('pd-held');
    const a = samples[0], b = samples[samples.length - 1];
    if (a && b && b.t - a.t > 8 && performance.now() - b.t < 120) omega = clamp(((b.theta - a.theta) / (b.t - a.t)) * 1000, -7, 7);
  };
  grab.addEventListener('pointerup', release);
  grab.addEventListener('pointercancel', release);
  grab.addEventListener('lostpointercapture', release);

  function loop(now) {
    frame = visible ? requestAnimationFrame(loop) : 0;
    const dt = Math.min(0.033, (now - last) / 1000 || 0.016);
    last = now;
    if (!grabbed) step(dt);
    wipe();
    render?.(visibleAngle(), omega);
  }
  const stop = () => { if (frame) cancelAnimationFrame(frame); frame = 0; };
  const start = () => {
    if (!frame && visible && !paused && !motion.matches && !document.hidden && !root.closest('[inert]')) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    }
  };

  measure(); wipe();
  new ResizeObserver(() => { measure(); wipe(); render?.resize?.(); }).observe(stage);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !paused && !motion.matches) { void loadThree(); start(); }
    else stop();
  }, { rootMargin: pause ? '0px' : '300px 0px' }).observe(stage);
  // The wordmark releases its inert content and emits resize after the reveal.
  if (upright) addEventListener('resize', start, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else start(); });

  function syncReading() {
    if (!next) return;
    const reading = paused || motion.matches;
    root.toggleAttribute('data-pd-reading', reading);
    pause.hidden = motion.matches;
    next.hidden = !reading;
    if (reading) { release(); showQuestion(index); showAnswer(index); }
  }
  if (next) {
    next.addEventListener('click', () => {
      index = (index + 1) % PAIRS.length;
      showQuestion(index); showAnswer(index);
    });
    syncReading();
  }
  if (pause) {
    pause.addEventListener('click', () => {
      paused = !paused;
      pause.textContent = openingCord ? (paused ? 'Resume pendulum motion' : 'Pause pendulum motion')
        : (paused ? 'Resume swing' : 'Pause swing');
      syncReading();
      if (paused) stop();
      else if (visible) { void loadThree(); start(); }
    });
    motion.addEventListener('change', () => {
      syncReading();
      if (motion.matches) stop();
      else if (visible && !paused) { void loadThree(); start(); }
    });
  }

  let loading = false;
  async function loadThree() {
    if (loading || isConstrainedConnection()) return;
    loading = true;
    try {
      const mod = await import('./pendulum-3d.js');
      render = mod.createTile({ canvas, stage, upright, getGeometry: () => ({ w, h, S, pivotX, pivotY, rope }) });
      render(visibleAngle(), omega);
      root.classList.add('pd-3d');
      canvas.addEventListener('webglcontextlost', () => {
        render = null;
        root.classList.remove('pd-3d');
      }, { once: true });
    } catch {
      render = null;
      root.classList.remove('pd-3d'); /* the CSS tile stays visible */
    }
  }
}
