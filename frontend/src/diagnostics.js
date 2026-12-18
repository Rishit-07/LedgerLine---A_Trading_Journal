/* Technical details attached to a support ticket so the team can reproduce a problem.
   Nothing is read from the account, journal or storage; the user sees the list before sending. */
const recent = [];
const keep = (text) => { recent.push(String(text).replace(/\s+/g, ' ').slice(0, 240)); if (recent.length > 5) recent.shift(); };
const trail = [], failed = [];
const note = (list, max, text) => { list.push(new Date().toTimeString().slice(0, 8) + ' ' + String(text).replace(/\s+/g, ' ').slice(0, 100)); if (list.length > max) list.shift(); };
let started = false;

export function startErrorCapture() {
  if (started) return;
  started = true;
  addEventListener('error', (event) => keep((event.message || 'Error') + (event.filename ? ' @ ' + new URL(event.filename, location.href).pathname.split('/').pop() + ':' + (event.lineno ?? '') : '')));
  // What the person last did: pages they opened and the labels of buttons they pressed. Never what they typed.
  addEventListener('click', (event) => {
    const target = event.target?.closest?.('button, a');
    const label = target?.getAttribute('aria-label') || target?.textContent;
    if (label?.trim() && !target.closest('[data-no-trail]')) note(trail, 15, 'clicked "' + label.trim().slice(0, 50) + '" on ' + location.pathname);
  }, true);
  addEventListener('popstate', () => note(trail, 15, 'opened ' + location.pathname));
  // Failed calls to our own API: method, path (no query) and status only. No bodies, headers or tokens.
  const nativeFetch = window.fetch;
  window.fetch = function (input, init) {
    const result = nativeFetch.apply(this, arguments);
    try {
      const url = new URL(typeof input === 'string' ? input : input.url, location.href);
      const method = (init?.method ?? input?.method ?? 'GET').toUpperCase();
      if (url.origin === location.origin && url.pathname.startsWith('/api/')) {
        result.then((response) => { if (!response.ok) note(failed, 6, method + ' ' + url.pathname + ' ' + response.status); },
          () => note(failed, 6, method + ' ' + url.pathname + ' network error'));
      }
    } catch { /* not a URL we can describe */ }
    return result;
  };
  addEventListener('unhandledrejection', (event) => keep('Unhandled: ' + (event.reason?.message ?? event.reason ?? 'rejection')));
}

export function collectDiagnostics() {
  const connection = navigator.connection;
  const theme = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  let referrer = '';
  try { referrer = document.referrer ? new URL(document.referrer).pathname : ''; } catch { /* ignore */ }
  return {
    page: location.pathname,
    appVersion: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '',
    userAgent: navigator.userAgent,
    platform: navigator.userAgentData?.platform || navigator.platform || '',
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: screen.width + 'x' + screen.height,
    viewport: innerWidth + 'x' + innerHeight,
    pixelRatio: String(devicePixelRatio),
    theme,
    online: navigator.onLine ? 'yes' : 'no',
    connection: connection ? [connection.effectiveType, connection.saveData ? 'data-saver' : ''].filter(Boolean).join(' ') : '',
    cookiesEnabled: navigator.cookieEnabled ? 'yes' : 'no',
    touch: navigator.maxTouchPoints > 0 ? 'yes' : 'no',
    referrer,
    recentErrors: [...recent],
    pageTitle: document.title,
    heading: document.querySelector('main h1, h1')?.textContent?.trim() ?? '',
    queryKeys: [...new Set(new URLSearchParams(location.search).keys())].join(','),
    scrolled: Math.round(scrollY) + 'px',
    trail: [...trail],
    failedRequests: [...failed],
    pageNotes: [...document.querySelectorAll('[role="alert"], [role="status"], .error, [data-error]')].filter((el) => !el.closest('dialog')).map((el) => el.textContent.trim()).filter(Boolean).slice(0, 6),
  };
}

export const describeDiagnostics = (details) => Object.entries(details)
  .filter(([, value]) => Array.isArray(value) ? value.length : value !== '')
  .map(([key, value]) => key + ': ' + (Array.isArray(value) ? value.join(' | ') : value)).join('\n');
