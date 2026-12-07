/* Shows push notifications sent through Firebase Cloud Messaging and opens the right page when one is tapped.
   Plain service worker: it does not load the Firebase SDK, so nothing here is fetched from a third party. */
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
  const note = payload.notification ?? {};
  const link = payload.fcmOptions?.link ?? payload.data?.link ?? '/notifications';
  event.waitUntil(self.registration.showNotification(note.title || 'Ledgerline', {
    body: note.body || '', icon: '/ledgerline-icon.svg', badge: '/ledgerline-icon.svg', data: { link },
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.link ?? '/notifications', self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then((clients) => {
    for (const client of clients) if ('focus' in client) { client.navigate(target.href); return client.focus(); }
    return self.clients.openWindow(target.href);
  }));
});

// Navigation recovery only. Never cache workspace documents, APIs or assets.
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.mode !== 'navigate' || request.method !== 'GET' || url.origin !== self.location.origin
    || /^\/api(?:\/|$)/.test(url.pathname) || /\.[^/]+$/.test(url.pathname)) return;
  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta name="color-scheme" content="light dark">
<title>Offline | LedgerLine</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;font:1rem/1.5 system-ui;background:#f6f7fa;color:#182236;padding:1rem}
  main{max-width:30rem;margin:12vh auto 0;padding:clamp(1rem,5vw,2rem);border-radius:1.25rem;border:1px solid #d7dce7;background:#fff}
  h1{font-size:1.75rem;line-height:1.15;margin:.25rem 0}
  a{display:inline-flex;align-items:center;min-height:44px;padding:.5rem 1rem;border-radius:.75rem;background:#3b50c5;color:#fff}
  a:focus-visible{outline:3px solid #354cc0;outline-offset:4px}
  @media(prefers-color-scheme:dark){body{background:#121722;color:#e9ebf4}main{background:#1c2433;border-color:#3a4860}a{background:#5365d3}a:focus-visible{outline-color:#a0b1ff}}
</style>
<main><h1>You’re offline</h1><p>Reconnect to open LedgerLine. Your journal can’t be loaded offline.</p><a href="">Try again</a></main>
</html>`, { status: 503, headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
  } })));
});
