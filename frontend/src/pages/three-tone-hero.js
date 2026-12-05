import artwork from '../assets/three-tone-ledger.webp';
import './three-tone-hero.css';

export function mountThreeToneHero(landing) {
  const original = landing.querySelector('#lp-hero.lp-hero');
  const nav = landing.querySelector('.lp-top');
  if (!original || !nav) return false;
  const template = document.createElement('template');
  // The prototype uses only authored copy and a bundled asset.
  template.innerHTML = `<section class="tone-hero" id="lp-hero" aria-labelledby="tone-title">
    <div class="tone-hero-inner">
      <div class="tone-index"><span>LedgerLine / The trading journal</span><span>Volume 01</span></div>
      <div class="tone-copy">
        <h1 id="tone-title"><span><b>Trade with</b></span><span><b>intent.</b></span></h1>
        <p>A trading journal for the decisions behind every trade. Plan your risk, log what you did, and see what repeats.</p>
        <div class="tone-actions">
          <a class="btn btn-primary tone-start" href="/auth" data-public-account="Open your journal" data-account-path="/journal" data-no-icon>
            <span data-account-label>Start your journal</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="2"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>
          </a>
          <a class="tone-link" href="#lp-hz">See the workflow</a>
        </div>
      </div>
      <figure class="tone-art" aria-hidden="true">
        <img src="${artwork}" width="1120" height="1120" alt="" fetchpriority="high" decoding="async" draggable="false">
      </figure>
      <div class="tone-foot" aria-hidden="true"><span>Plan. Log. Review.</span><span>01 / The decision log</span></div>
    </div>
  </section>`;
  original.replaceWith(template.content);
  landing.classList.add('ll-notebook-home', 'three-tone-home');

  function measureNav() {
    landing.style.setProperty('--notebook-nav-height', nav.offsetHeight + 'px');
  }
  measureNav();
  if ('ResizeObserver' in window) new ResizeObserver(measureNav).observe(nav);
  return true;
}
