const routes = new Set([
  '/dashboard', '/profile', '/journal', '/plan', '/history', '/calendar', '/mistake', '/sizing', '/forecast',
  '/notifications', '/streak', '/settings', '/badges', '/rewards', '/tickets', '/subscriptions', '/clubs',
]);

// Local tabs are safe to load in place. Invite, checkout, and other deep-link queries use their existing handling.
const tabs = new Map([
  ['/notifications', new Set(['#settings', '#newsletter'])],
  ['/settings', new Set(['#account', '#account-edit', '#metatrader', '#rules', '#notifications', '#appearance',
    '#portfolio', '#security', '#devices', '#privacy', '#billing'])],
  ['/subscriptions', new Set(['#plans', '#usage', '#invoices'])],
]);

export function workspaceMorphPath(url, origin) {
  if (url.origin !== origin || !routes.has(url.pathname)) return null;
  if (url.search) {
    if (url.pathname !== '/streak' || url.search !== '?tab=friends' || url.hash) return null;
  }
  return !url.hash || tabs.get(url.pathname)?.has(url.hash) ? url.pathname : null;
}
