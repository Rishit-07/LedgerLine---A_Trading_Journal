/* Landing page pricing: monthly/yearly switch and a count-up when the section scrolls into view.
   The prices below must match backend/src/billing-config.js (a backend test checks this). */
import { subscriptionWithTerm } from './features/billing/route.js';

const PRICES = {
  free: { monthly: 0, yearly: 0 },
  pro: { monthly: 15, yearly: 149, intro: 10.5 },
  mentor: { monthly: 17.99, yearly: 179, intro: 12.59 },
};
const money = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(2));
// Whole months a yearly plan saves against paying monthly. The copy is worked out, so it can never promise more than the prices give.
const freeMonths = (p) => {
  const n = Math.floor((p.monthly * 12 - p.yearly) / p.monthly + 1e-9);
  return n >= 1 ? ({ 1: 'One month', 2: 'Two months', 3: 'Three months' }[n] ?? `${n} months`) : '';
};

export function initLandingPricing() {
  const root = document.getElementById('pricing');
  if (!root) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // The editorial cards keep their final price visible throughout scrolling.
  const animatePrices = !reduce && !root.closest('.ed-landing');
  const buttons = [...root.querySelectorAll('[data-term]')];
  let term = 'monthly';
  let shown = false;
  let paintVersion = 0;

  const target = (key) => PRICES[key][term];
  const text = (card, key) => {
    const p = PRICES[key];
    for (const link of card.querySelectorAll('a[href]')) {
      const next = subscriptionWithTerm(link.getAttribute('href'), term);
      if (next) link.href = next;
    }
    card.querySelector('.lp-per').textContent = key === 'free' ? 'forever' : term === 'monthly' ? 'a month' : 'a year';
    card.querySelector('[data-note]').textContent =
      key === 'free' ? 'No card, no trial clock.'
        : term === 'monthly' ? `First payment $${money(p.monthly)}. Your second payment is 30% off ($${money(p.intro)}), then $${money(p.monthly)} again.`
          : `About $${money(Math.round((p.yearly / 12) * 100) / 100)} a month.${freeMonths(p) ? ' ' + freeMonths(p) + ' free.' : ''}`;
  };
  const tween = (el, to, version, from = 0) => {
    if (reduce) { el.textContent = money(to); return; }
    const start = performance.now(), dur = 900;
    // A paused tab may never finish its frames. Do not overwrite a newer period.
    setTimeout(() => { if (version === paintVersion) el.textContent = money(to); }, dur + 250);
    const step = (now) => {
      if (version !== paintVersion) return;
      const t = Math.min(1, (now - start) / dur), e = 1 - (1 - t) ** 3;
      el.textContent = money(Math.round((from + (to - from) * e) * 100) / 100);
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const paint = (animate) => {
    const version = ++paintVersion;
    for (const card of root.querySelectorAll('[data-plan]')) {
      const key = card.dataset.plan, amt = card.querySelector('[data-count]');
      text(card, key);
      if (!animate) { amt.textContent = money(target(key)); continue; }
      if (term === 'monthly' && !shown) tween(amt, target(key), version);
      else { amt.classList.remove('roll'); void amt.offsetWidth; amt.classList.add('roll'); amt.textContent = money(target(key)); }
    }
  };
  for (const b of buttons) b.addEventListener('click', () => {
    if (b.dataset.term === term) return;
    term = b.dataset.term;
    for (const x of buttons) x.setAttribute('aria-pressed', String(x === b));
    shown = true;
    paint(animatePrices);
  });
  paint(false);
  if (!animatePrices || !('IntersectionObserver' in window)) return;
  const plans = root.querySelector('.lp-plans');
  if (!plans) return;
  new IntersectionObserver((entries, io) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    paint(true);
    shown = true;
  }, { threshold: 0.05 }).observe(plans);
}
