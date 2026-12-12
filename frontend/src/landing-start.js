import { initLetterPortal } from './letter-portal.js';
import { initLandingPricing } from './landing-pricing.js';
import { resolveLandingVariant, useBentoHero } from './pages/landing-variant.js';
import { mountEditorialLanding, mountNotebookHero } from './pages/editorial-landing.js';
import { mountPendulumHero } from './pages/pendulum-hero.js';
import { subscriptionRedirect } from './features/billing/route.js';
import { togglePageTheme } from './pages/shared.js';
import { bindPublicAccount } from './pages/public-account.js';
import { isConstrainedConnection } from './network-quality.js';

export function enhanceLanding(landing) {
  const root = document.documentElement;
  let smoothScroll;
  let themeToggle = landing.querySelector('[data-action="toggleTheme"]');
  function paintLandingTheme() {
    const dark = root.classList.contains('dark');
    for (const button of [themeToggle, landing.querySelector('[data-letter-theme]')].filter(Boolean)) {
      button.textContent = dark ? 'Light mode' : 'Dark mode';
      button.setAttribute('aria-pressed', String(dark));
    }
  }

  paintLandingTheme();
  root.addEventListener('ledgerline:theme-changed', paintLandingTheme);
  const variant = resolveLandingVariant(location.search);
  const editorial = variant === 'editorial' && mountEditorialLanding(landing);
  const landingParams = new URLSearchParams(location.search);
  const usePendulumOpening = variant === 'notebook' && landingParams.get('hero') !== 'notebook';
  if (variant === 'notebook') mountNotebookHero(landing, { classicChapters: usePendulumOpening, bento: useBentoHero(location.search) });
  const pendulumHero = usePendulumOpening && mountPendulumHero(landing);
  if (editorial) {
    themeToggle = landing.querySelector('[data-action="toggleTheme"]');
    paintLandingTheme();
  }
  for(const link of landing.querySelectorAll('a[href^="/billing"]')){
    const target=new URL(link.href);
    const subscription=subscriptionRedirect(target.pathname,target.search,target.hash);
    if(subscription)link.href=subscription;
    if(link.textContent.trim()==='Open Billing')link.textContent='Open Subscriptions';
  }
  if (!isConstrainedConnection()) void fetch('/api/health').catch(() => {});
  bindPublicAccount(landing, { defer: true });
  const toggleLandingTheme = togglePageTheme;
  themeToggle.addEventListener('click', toggleLandingTheme);

  const questions = [...document.querySelectorAll('.lp-faq button')];
  questions.forEach((button) =>
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') === 'false';
      questions.forEach((question) => {
        const expanded = question === button && open;
        question.setAttribute('aria-expanded', String(expanded));
        document.getElementById(question.getAttribute('aria-controls')).hidden = !expanded;
      });
    }),
  );

  initLandingPricing();
  if ((editorial || pendulumHero) && location.hash.length > 1) {
    try {
      const id = decodeURIComponent(location.hash.slice(1));
      document.getElementById(pendulumHero && id === 'lp-hero' ? 'trade-book' : id)
        ?.scrollIntoView({ behavior: 'instant', block: 'start' });
    } catch { /* malformed fragment */ }
  }
  if (editorial && new URLSearchParams(location.search).get('intro') !== '0') {
    initLetterPortal(landing, null, toggleLandingTheme);
    paintLandingTheme();
  }
  if (!editorial) {
    if (variant !== 'notebook' || landingParams.get('intro') !== '0') {
      initLetterPortal(landing, { scrollTo(target, options) {
        if (smoothScroll) smoothScroll.scrollTo(target, options);
        else window.scrollTo({top:target,behavior:'instant'});
      } }, toggleLandingTheme);
    }
    paintLandingTheme();
    const startClassic = () => {
      void import('./classic-landing.js').then(({ initClassicLanding }) => {
        smoothScroll = initClassicLanding(landing, { bindPendulum: !pendulumHero });
      }).catch((error) => console.warn('Classic landing enhancements unavailable', error));
    };
    if (!pendulumHero || location.hash || scrollY > 0) startClassic();
    else {
      // The notebook and pendulum already work. Load the lower-page effects
      // on interaction, without competing with the opening text and controls.
      const pending = new AbortController();
      const start = () => { pending.abort(); startClassic(); };
      const options = { signal: pending.signal, passive: true };
      addEventListener('scroll', start, options);
      addEventListener('keydown', start, options);
      landing.addEventListener('click', (event) => {
        if (event.target.closest?.('a[href^="#"], #main-content button')) start();
      }, options);
    }
  }
}
