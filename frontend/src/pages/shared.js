import { transitionTheme } from '../theme-transition.js';
import { animatePageEntry } from './navigation.js';
import { remember } from '../consent.js';
import { setVisitTheme } from '../theme-preference.js';

export function mountPage(previous, markup, { animate = true } = {}) {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  const page = template.content.firstElementChild;
  previous.replaceWith(page);
  const main = page.matches('main, [role="main"]') ? page : page.querySelector('main, [role="main"]');
  if (main) {
    main.id ||= 'main-content';
    if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
    const skip = document.querySelector('.skip-link');
    if (skip) skip.hash = main.id;
  }
  if (animate) animatePageEntry(page);
  return page;
}

export function paintPageTheme(dark) {
  const root = document.documentElement;
  if (root.classList.contains('dark') === dark) return;
  root.classList.toggle('dark', dark);
  root.dispatchEvent(new Event('ledgerline:theme-changed'));
}

export function choosePageTheme(dark) {
  setVisitTheme(dark);
  remember('ledgerline-theme', dark ? 'dark' : 'light');
  paintPageTheme(dark);
}

export function togglePageTheme(event) {
  const dark = !document.documentElement.classList.contains('dark');
  transitionTheme(event, () => choosePageTheme(dark));
}

export function bindPageTheme(page, signal) {
  const button = page.querySelector('[data-page-theme]');
  if (!button) return;
  const root = document.documentElement;

  function update() {
    const dark = root.classList.contains('dark');
    const label = dark ? 'Light mode' : 'Dark mode';
    (button.querySelector('[data-theme-label]') ?? button).textContent = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(dark));
  }

  update();
  button.addEventListener('click', togglePageTheme);
  const sync = () => { if (page.isConnected) update(); else root.removeEventListener('ledgerline:theme-changed',sync); };
  root.addEventListener('ledgerline:theme-changed',sync,{signal});
}
