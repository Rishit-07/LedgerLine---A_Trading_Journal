const routes = new Set(['/dashboard', '/profile', '/journal', '/plan', '/history', '/calendar', '/mistake', '/sizing', '/forecast']);

export function workspaceMorphPath(url, origin) {
  return url.origin === origin && !url.search && !url.hash && routes.has(url.pathname) ? url.pathname : null;
}
