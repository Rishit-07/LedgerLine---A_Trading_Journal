import { allowsAnalytics } from './consent.js';
import { appPages, prefixPages, publicPages } from './routes.js';

const exact = new Set([...Object.keys(appPages), ...publicPages.filter((route) => route !== '/legal')]);
const normalize = (pathname) => pathname.replace(/\/+$/, '') || '/';

// This allowlist is the only data that can leave the browser.
export function siteRouteFamily(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/') || /[?#]/.test(pathname)) return null;
  const path = normalize(pathname);
  if (exact.has(path)) return path;
  return prefixPages.find((family) => {
    const prefix = family.slice(0, -1);
    if (!path.startsWith(prefix)) return false;
    const segment = path.slice(prefix.length);
    return segment.length > 0 && !segment.includes('/');
  }) ?? null;
}

let started = false;

// Count only distinct route visits in this document. No identifiers are generated or stored.
export function startSiteAnalytics(pathname = location.pathname) {
  if (started) return;
  started = true;
  let current = normalize(pathname), sent = false, queued = false;
  const report = () => {
    const route = siteRouteFamily(current);
    if (!route || sent || !allowsAnalytics()) return;
    sent = true;
    void fetch('/api/analytics/page-view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ route }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      keepalive: true,
    }).catch(() => { /* An unavailable counter never interrupts navigation. */ });
  };
  const observe = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const next = normalize(location.pathname);
      if (next !== current) { current = next; sent = false; }
      report();
    });
  };
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      observe();
      return result;
    };
  }
  window.addEventListener('popstate', observe);
  window.addEventListener('ledgerline-consent', () => { if (!queued) report(); });
  report();
}
