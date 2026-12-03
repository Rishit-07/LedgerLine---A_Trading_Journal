import { transitionTheme } from '../theme-transition.js';
import { animatePageEntry } from './navigation.js';
import { remember } from '../consent.js';

export function mountPage(previous, markup, { animate = true } = {}) {
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  const page = template.content.firstElementChild;
  previous.replaceWith(page);
  if (animate) animatePageEntry(page);
  return page;
}

export function togglePageTheme(event) {
  const root = document.documentElement;
  transitionTheme(event, () => {
    root.classList.toggle('dark');
    remember('ledgerline-theme', root.classList.contains('dark') ? 'dark' : 'light');
    root.dispatchEvent(new Event('ledgerline:theme-changed'));
  });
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
