import './styles/letter-portal.css';

const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => { const t = clamp(value); return t * t * (3 - 2 * t); };
const glyph = 'M0 0H24V73H78V96H0Z';
const secondL = 329;
const wordWidth = 526;
const strokeCenter = secondL + 12;

export function initLetterPortal(landing, lenis, toggleTheme) {
  const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)');
  const hero = landing.querySelector('#trade-book') ?? landing.querySelector('#lp-hero');
  const editorial = landing.classList.contains('ed-landing');
  const releaseStage = editorial || hero?.matches('.ed-hero--classic');
  const inkEnabled = editorial && new URLSearchParams(location.search).get('reveal') === 'ink';
  if (!hero || prefersReduced.matches || location.hash || window.scrollY > 8
      || performance.getEntriesByType('navigation')[0]?.type === 'back_forward'
      || !CSS.supports('transform', 'translateY(1px)')) return;

  const runway = document.createElement('div');
  runway.className = 'letter-runway';
  const stage = document.createElement('div');
  stage.className = 'letter-stage';
  const cover = document.createElement('div');
  cover.className = editorial ? 'letter-cover letter-editorial' : 'letter-cover';
  cover.hidden = true;
  cover.setAttribute('role', 'region');
  cover.setAttribute('aria-label', 'LedgerLine introduction');
  const inkMarkup = inkEnabled ? `
    <g class="letter-ink-bleed" fill="black" opacity="0">
      <path d="M-88 9C-104-13-70-24-79-46S-42-65-31-83 0-96 16-87 33-102 52-81 58-55 82-52 97-34 89-22 111 1 103 24 72 34 81 57 57 73 39 68 25 100-5 87-45 101-55 75-92 67-82 45-113 31-88 9Z"/>
      <path d="M-111-38c-8-7-17 0-14 7s13 7 14-7ZM94 72c-6-8-17 4-13 11s17 0 13-11ZM46-110c-2-10-13-9-16-2s12 12 16 2Z"/>
    </g>` : '';
  const logoMarkup = editorial ? '<img class="letter-site-logo" src="/ledgerline-icon.svg" width="100" height="100" alt="" fetchpriority="high">' : '';
  cover.innerHTML = `
    <svg class="letter-film" aria-hidden="true" focusable="false">
      <defs>
        <mask id="letter-iris" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse">
          <rect width="100%" height="100%" fill="white"/>
          <path class="letter-aperture" d="${glyph}" fill="black" opacity="0"/>
          ${inkMarkup}
        </mask>
      </defs>
      <rect class="letter-backdrop" width="100%" height="100%" mask="url(#letter-iris)"/>
      <g class="letter-wordmark">
        <path class="letter-reveal-glyph" d="${glyph}" transform="translate(${secondL} 0)"/>
        <g class="letter-word-rest">
          <path class="letter-brand" d="${glyph}"/>
          <text class="letter-brand" x="84" y="96" textLength="239" lengthAdjust="spacingAndGlyphs">edger</text>
          <text x="413" y="96" textLength="113" lengthAdjust="spacingAndGlyphs">ine</text>
        </g>
      </g>
    </svg>
    ${logoMarkup}
    <div class="letter-cover-ui">
      <div class="letter-cover-actions">
        <button type="button" class="btn btn-secondary" data-letter-theme>Dark mode</button>
        <button type="button" class="btn btn-secondary letter-skip">Skip intro</button>
      </div>
      <p class="letter-cue"><span aria-hidden="true">↓</span> Scroll to enter</p>
    </div>`;

  const originTop = hero.getBoundingClientRect().top;
  hero.before(runway);
  runway.append(stage);
  stage.append(hero);
  landing.append(cover);
  const svg = cover.querySelector('svg');
  const mask = svg.querySelector('mask');
  const cutout = mask.querySelector('.letter-aperture');
  const ink = mask.querySelector('.letter-ink-bleed');
  const rects = [...svg.querySelectorAll('rect')];
  const wordmark = svg.querySelector('.letter-wordmark');
  const rest = svg.querySelector('.letter-word-rest');
  const revealGlyph = svg.querySelector('.letter-reveal-glyph');
  const ui = cover.querySelector('.letter-cover-ui');
  const logo = cover.querySelector('.letter-site-logo');
  const skip = cover.querySelector('.letter-skip');
  cover.querySelector('[data-letter-theme]').addEventListener('click', toggleTheme);
  const coveredElements = [
    landing.querySelector('#main-content'), landing.querySelector('.ed-nav, .lp-top'),
    landing.querySelector('.si')
  ].filter(Boolean);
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
    const travelled = Math.max(0, originTop - runwayRect.top);
    const progress = clamp(travelled / distance);
    if (releaseStage && travelled >= distance) {
      skipIntro({ top: Math.max(0, window.scrollY - distance) });
      return;
    }
    // Page zoom and the landing pane's overflow clamp make sticky positioning unreliable.
    const zoom = runwayRect.width / Math.max(1, runway.clientWidth);
    const offset = Math.min(travelled, distance) / zoom;
    const position = 'translateY(' + offset.toFixed(2) + 'px)';
    if (stage.style.transform !== position) stage.style.transform = position;
    setCovered(releaseStage || progress < .995);
    if (!held) return;

    // Fixed inset fills the layout viewport. Overscan for the visual viewport's
    // address-bar/rotation changes, accounting for the page's CSS zoom.
    const backdrop = cover.getBoundingClientRect();
    const scaleY = backdrop.height / Math.max(1, cover.clientHeight);
    const visibleBottom = (window.visualViewport?.height ?? innerHeight) + (window.visualViewport?.offsetTop ?? 0);
    const needed = Math.ceil(Math.max(innerHeight, visibleBottom) / Math.max(.1, scaleY)) + 2;
    const heightStyle = needed + 'px';
    if (cover.style.minHeight !== heightStyle) cover.style.minHeight = heightStyle;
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
    const fit = Math.min(width * .86 / wordWidth, height * .32 / 96, 2.55);
    const initialX = (width - wordWidth * fit) / 2 + strokeCenter * fit;
    const initialY = height * .455;
    // Hold the complete wordmark briefly, then fade the second L into the aperture.
    const opening = smooth((progress - .035) / .24);
    const travel = clamp((progress - .045) / .955);
    const center = smooth(travel / .43);
    const x = initialX + (width / 2 - initialX) * center;
    const y = initialY + (height / 2 - initialY) * center;
    // Zoom into the middle of the vertical stroke, so the mask fully clears the viewport.
    const finalScale = Math.max(width / 24, height / 90) * 1.2;
    const scale = fit * Math.pow(finalScale / fit, Math.pow(travel, 1.5));
    const t = `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(4)}) translate(-${strokeCenter} -45)`;
    cutout.setAttribute('transform', `${t} translate(${secondL} 0)`);
    wordmark.setAttribute('transform', t);
    if (ink) {
      // Keep the same letter and timing up front. Irregular pools expand
      // from its stroke near the handoff, without WebGL or a video download.
      const spread = smooth((progress - .37) / .61);
      ink.setAttribute('opacity', smooth((progress - .39) / .18).toFixed(3));
      const reach = Math.hypot(width, height) / 130;
      ink.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(.12 + reach * spread).toFixed(3)})`);
    }
    cutout.setAttribute('opacity', opening.toFixed(4));
    revealGlyph.style.opacity = 1 - opening;
    const restOpacity = 1 - smooth((progress - .11) / .37);
    rest.style.opacity = restOpacity;
    if (logo) {
      logo.style.setProperty('--letter-logo-baseline', (initialY - 45 * fit) + 'px');
      logo.style.opacity = restOpacity;
    }
    svg.style.opacity = 1 - smooth((progress - .91) / .085);
    ui.style.setProperty('--letter-cue-opacity', 1 - smooth(progress / .42));
  }

  function requestPaint() {
    if (!ended && !frame) frame = requestAnimationFrame(paint);
  }

  function skipIntro({ focus = false, jump = true, top } = {}) {
    if (ended) return;
    ended = true;
    const target = top ?? Math.max(0, window.scrollY + runway.getBoundingClientRect().top - originTop);
    setCovered(false);
    window.removeEventListener('scroll', requestPaint);
    window.removeEventListener('resize', requestPaint);
    window.visualViewport?.removeEventListener('resize', requestPaint);
    prefersReduced.removeEventListener('change', reduce);
    landing.removeEventListener('focusin', uncoverForFocus);
    cancelAnimationFrame(frame);
    runway.before(hero);
    runway.remove();
    cover.remove();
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
  window.visualViewport?.addEventListener('resize', requestPaint);
  prefersReduced.addEventListener('change', reduce);
  landing.addEventListener('focusin', uncoverForFocus);
  paint();
}
