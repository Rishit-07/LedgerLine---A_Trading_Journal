import { isWorkspaceMorphRoute, playWorkspaceMorph, workspaceMorphSurface } from './page-morph.js';

const pages = new Set(['/', '/auth', '/about', '/privacy', '/terms', '/cookies', '/legal', '/support', '/onboarding', '/streak/invite', '/dashboard', '/admin', '/admin/users', '/admin/mentors', '/admin/tickets', '/admin/chat', '/admin/events', '/admin/billing', '/admin/newsletter', '/admin/audit',
  '/journal','/history','/profile','/settings','/badges','/rewards','/streak','/messages','/calendar','/plan','/subscriptions','/mentor-verification','/tickets','/mentorship','/mentor/join','/notifications','/mistake','/sizing','/forecast','/reports','/portfolio','/clubs','/people','/spaces','/coach']);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let workspaceLinkRouter;
export function setWorkspaceLinkRouter(router) { workspaceLinkRouter = router; }

export function animatePageEntry(page) {
  document.documentElement.removeAttribute('data-page-loading');
  if (reduceMotion.matches || typeof page.animate !== 'function') return;
  if (isWorkspaceMorphRoute(location.pathname) && playWorkspaceMorph(workspaceMorphSurface(page), true)) return;
  page.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 230, easing: 'ease-out' });
}

export function animatePageExit(page) {
  if (reduceMotion.matches || typeof page.animate !== 'function') return;
  return page.animate([{ opacity: getComputedStyle(page).opacity }, { opacity: 0 }], {
    duration: 150, easing: 'ease-in', fill: 'forwards',
  });
}

export function bindPageNavigation() {
  let exit;
  addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    exit?.cancel();
    exit = undefined;
  });
  document.addEventListener('click', (event) => {
    if (
      event.defaultPrevented ||
      event.button ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    if (!(event.target instanceof Element)) return;
    const anchor = event.target.closest('a[href]');
    if (!anchor || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;

    const destination = new URL(anchor.href);
    // A page-specific click handler has already had a chance to open its own dialog.
    if (workspaceLinkRouter?.(anchor, destination)) { event.preventDefault(); return; }
    if (reduceMotion.matches) return;
    const path = location.pathname;
    const workspace = isWorkspaceMorphRoute(path) && isWorkspaceMorphRoute(destination.pathname);
    if (
      destination.origin !== location.origin ||
      destination.pathname === path ||
      (!workspace && (!pages.has(path) || !pages.has(destination.pathname)))
    )
      return;
    const page = document.querySelector('.n-root:not([hidden])');
    if (!page || typeof page.animate !== 'function') return;
    event.preventDefault();
    if (exit) return;
    exit = (workspace && playWorkspaceMorph(workspaceMorphSurface(page), false)) || animatePageExit(page);
    exit.finished.then(
      () => location.assign(destination.href),
      () => {},
    );
  });
}
