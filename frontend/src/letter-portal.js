import '@fontsource/dm-serif-display/latin-400.css';
import './styles/letter-portal.css';
import { serifWordmark } from './letter-wordmark.js';

const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t); };
const { aperture: glyph, secondL, width: wordWidth, height: wordHeight, bottom, stem } = serifWordmark;
const strokeCenter = secondL + stem.centerX;

export function initLetterPortal(landing, lenis, toggleTheme) {
  const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)');
  const hero = landing.querySelector('#lp-hero');
  if (!hero || prefersReduced.matches || location.hash || window.scrollY > 8
      || performance.getEntriesByType('navigation')[0]?.type === 'back_forward'
      || !CSS.supports('transform', 'translateY(1px)')) return;

  const runway = document.createElement('div');
  runway.className = 'letter-runway';
  const stage = document.createElement('div');
  stage.className = 'letter-stage';
  const cover = document.createElement('div');
  cover.className = 'letter-cover';
  cover.hidden = true;
  cover.setAttribute('data-wordmark-entering', '');
  cover.setAttribute('role', 'region');
  cover.setAttribute('aria-label', 'LedgerLine introduction');
  cover.innerHTML = `
    <svg class="letter-film" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="letter-paper" x1="0" y1="0" x2="0" y2="1">
          <stop class="letter-paper-top"/>
          <stop class="letter-paper-middle" offset=".54"/>
          <stop class="letter-paper-bottom" offset="1"/>
        </linearGradient>
        <linearGradient id="letter-rule-ink" x1="0" y1="0" x2="1" y2="0">
          <stop class="letter-rule-stop" stop-opacity="0"/>
          <stop class="letter-rule-stop" offset=".24"/>
          <stop class="letter-rule-stop" offset=".76"/>
          <stop class="letter-rule-stop" offset="1" stop-opacity="0"/>
        </linearGradient>
        <mask id="letter-iris" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse">
          <rect width="100%" height="100%" fill="white"/>
          <path class="letter-aperture" d="${glyph}" fill="black" opacity="0"/>
        </mask>
      </defs>
      <g mask="url(#letter-iris)">
        <rect class="letter-backdrop" width="100%" height="100%"/>
        <svg class="letter-paper-rules" x="0" y="69%" width="100%" height="23%" viewBox="0 0 1000 112" preserveAspectRatio="none">
          <path d="M0 1H1000 M0 28H1000 M0 55H1000 M0 82H1000 M0 109H1000"/>
        </svg>
      </g>
      <g class="letter-wordmark-entry">
        <g class="letter-wordmark">
          <path class="letter-reveal-glyph" d="${glyph}" transform="translate(${secondL} 0)"/>
          <g class="letter-word-rest">
            <path class="letter-brand" d="${serifWordmark.ledger}"/>
            <path d="${serifWordmark.ine}"/>
          </g>
        </g>
      </g>
    </svg>
    <div class="letter-cover-ui">
      <div class="letter-cover-actions">
        <button type="button" class="btn btn-secondary" data-letter-theme>Dark mode</button>
        <button type="button" class="btn btn-secondary letter-skip">Skip intro</button>
      </div>
      <p class="letter-tagline">A trading journal for better decisions</p>
      <div class="letter-progress" aria-hidden="true"><span></span></div>
      <p class="letter-cue"><span aria-hidden="true">↓</span> Scroll to enter</p>
    </div>`;

  hero.before(runway);
  runway.append(stage);
  stage.append(hero, cover);
  const svg = cover.querySelector('svg');
  const mask = svg.querySelector('mask');
  const cutout = mask.querySelector('path');
  const rects = [...svg.querySelectorAll('rect')];
  const entry = svg.querySelector('.letter-wordmark-entry');
  const finishEntry = () => cover.removeAttribute('data-wordmark-entering');
  entry.addEventListener('animationend', finishEntry, { once:true });
  const wordmark = svg.querySelector('.letter-wordmark');
  const rest = svg.querySelector('.letter-word-rest');
  const revealGlyph = svg.querySelector('.letter-reveal-glyph');
  const ui = cover.querySelector('.letter-cover-ui');
  const skip = cover.querySelector('.letter-skip');
  cover.querySelector('[data-letter-theme]').addEventListener('click', toggleTheme);
  const coveredElements = [hero, landing.querySelector('.lp-top'), landing.querySelector('.si')].filter(Boolean);
  const priorInert = coveredElements.map(el => el.inert);
  let held = false, frame = 0, ended = false, lastWidth = 0, lastHeight = 0;

  function setCovered(value) {
    if (value === held) return;
    held = value;
    cover.hidden = !value;
    stage.toggleAttribute('data-covered', value);
    coveredElements.forEach((el, index) => { el.inert = value || priorInert[index]; });
  }

  function paint() {
    frame = 0;
    if (ended || !runway.isConnected) return;
    const stageRect = stage.getBoundingClientRect();
    const runwayRect = runway.getBoundingClientRect();
    const distance = Math.max(1, runwayRect.height - stageRect.height);
    const progress = clamp(-runwayRect.top / distance);
    // Scrolling takes over immediately, without moving the letter away from its mask.
    if (progress > .01 && cover.hasAttribute('data-wordmark-entering')) finishEntry();
    // Page zoom and the landing pane's overflow clamp make sticky positioning unreliable.
    const zoom = runwayRect.width / Math.max(1, runway.clientWidth);
    const offset = Math.max(0, Math.min(-runwayRect.top, distance)) / zoom;
    const position = 'translateY(' + offset.toFixed(2) + 'px)';
    if (stage.style.transform !== position) stage.style.transform = position;
    setCovered(progress < .995);
    if (!held) return;

    const width = cover.clientWidth;
    const height = cover.clientHeight;
    if (!width || !height) return;
    if (width !== lastWidth || height !== lastHeight) {
      lastWidth = width;
      lastHeight = height;
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
      mask.setAttribute('x', 0);
      mask.setAttribute('y', 0);
      mask.setAttribute('width', width);
      mask.setAttribute('height', height);
      for (const rect of rects) { rect.setAttribute('width', width); rect.setAttribute('height', height); }
    }
    const fit = Math.min(width * .86 / wordWidth, height * .30 / wordHeight, .28);
    const initialX = (width - wordWidth * fit) / 2 + strokeCenter * fit;
    const initialY = height * .455;
    // Give the first bit of scroll to the solid L, without intercepting wheel or touch.
    const opening = smooth((progress - .06) / .24);
    const travel = clamp((progress - .07) / (1 - .07));
    const center = smooth(travel / .43);
    const x = initialX + (width / 2 - initialX) * center;
    const y = initialY + (height / 2 - initialY) * center;
    // Zoom into the middle of the vertical stroke, so the mask fully clears the viewport.
    const finalScale = Math.max(width / stem.width, height / stem.height) * 1.2;
    const scale = fit * Math.pow(finalScale / fit, Math.pow(travel, 1.5));
    const t = `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(4)}) translate(${-strokeCenter} ${-stem.centerY})`;
    cutout.setAttribute('transform', `${t} translate(${secondL} 0)`);
    wordmark.setAttribute('transform', t);
    cutout.setAttribute('opacity', opening.toFixed(4));
    revealGlyph.style.opacity = 1 - opening;
    rest.style.opacity = 1 - smooth((progress - .11) / .37);
    svg.style.opacity = 1 - smooth((progress - .91) / .085);
    ui.style.setProperty('--letter-cue-opacity', 1 - smooth(progress / .42));
    ui.style.setProperty('--letter-tagline-top', (initialY + (bottom - stem.centerY) * fit + 24).toFixed(1) + 'px');
    ui.style.setProperty('--letter-progress', progress.toFixed(4));
    ui.style.setProperty('--letter-progress-opacity', 1 - smooth((progress - .92) / .075));
  }

  function requestPaint() {
    if (!ended && !frame) frame = requestAnimationFrame(paint);
  }

  function skipIntro({ focus = false, jump = true } = {}) {
    if (ended) return;
    ended = true;
    const target = window.scrollY + runway.getBoundingClientRect().top;
    setCovered(false);
    window.removeEventListener('scroll', requestPaint);
    window.removeEventListener('resize', requestPaint);
    prefersReduced.removeEventListener('change', reduce);
    landing.removeEventListener('focusin', uncoverForFocus);
    cancelAnimationFrame(frame);
    runway.before(hero);
    runway.remove();
    if (jump) {
      if (lenis) lenis.scrollTo(target, { immediate:true });
      else window.scrollTo({ top: target, behavior:'instant' });
    }
    if (focus) {
      const title = hero.querySelector('h1');
      title?.setAttribute('tabindex', '-1');
      title?.focus({ preventScroll:true });
    }
    window.dispatchEvent(new Event('resize'));
  }

  function uncoverForFocus(event) {
    if (held && !cover.contains(event.target)) skipIntro({ jump:false });
  }
  function reduce(event) {
    if (event.matches) skipIntro({ jump:held });
  }
  skip.addEventListener('click', () => skipIntro({ focus:true }));
  cover.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); skipIntro({ focus:true }); }
  });
  window.addEventListener('scroll', requestPaint, { passive:true });
  window.addEventListener('resize', requestPaint);
  prefersReduced.addEventListener('change', reduce);
  landing.addEventListener('focusin', uncoverForFocus);
  paint();
}
