// Cloudflare Worker entrypoint: forwards /api/* to the Render backend (API_ORIGIN)
// and serves static assets for all other routes via env.ASSETS.
import { shareCard, shared, shareImage } from './src/share-metadata.js';
import { roomPath, communityRedirect } from './src/features/community/routes.js';
import { eventPageKey } from './src/features/events/routes.js';
import { subscriptionRedirect } from './src/features/billing/route.js';

const apiTypes = new Set(['application/json', 'application/zip', 'text/calendar', 'text/event-stream']);

const json = (status, body, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
    ...extra,
  },
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if (!env.API_ORIGIN || !env.PROXY_KEY) {
        // Visible in Workers Logs and `wrangler tail`; the browser only gets the short message.
        console.error('API not connected: missing ' + [!env.API_ORIGIN && 'API_ORIGIN', !env.PROXY_KEY && 'PROXY_KEY'].filter(Boolean).join(' and ') + ' on this Worker.');
        return json(503, { error: 'The API is not connected yet.', reason: 'api_not_connected' });
      }
      const upstream = new Request(new URL(url.pathname + url.search, env.API_ORIGIN), request);
      for (const name of [...upstream.headers.keys()]) {
        if (name.startsWith('x-ledgerline-')) upstream.headers.delete(name);
      }
      upstream.headers.set('x-ledgerline-client-ip', request.headers.get('cf-connecting-ip') ?? '');
      upstream.headers.set('x-ledgerline-country', request.cf?.country ?? '');
      upstream.headers.set('x-ledgerline-city', request.cf?.city ?? '');
      upstream.headers.set('x-ledgerline-proxy-key', env.PROXY_KEY);
      let response;
      try {
        response = await fetch(upstream, { redirect: 'manual' });
      } catch (error) {
        console.error('API unreachable at ' + new URL(env.API_ORIGIN).host + ': ' + (error?.message ?? 'unknown error'));
        return json(502, { error: 'The API did not answer.', reason: 'upstream_unreachable' }, { 'Retry-After': '5' });
      }
      // A sleeping free host answers with an HTML page, not JSON. Turn it into a JSON message the app can retry.
      const type = (response.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
      if ([502, 503, 504].includes(response.status) && type !== 'application/json') {
        console.error('API answered ' + response.status + ' with a non-JSON page (host asleep, deploying or crashed).');
        void response.body?.cancel().catch(() => {});
        return json(503, { error: 'The API is starting. Try again in a moment.', reason: 'upstream_waking' }, { 'Retry-After': '5' });
      }
      // These endpoints share the app origin. Do not serve an upstream error page
      // or other active content as a LedgerLine document.
      if (![204, 205, 304].includes(response.status) && !apiTypes.has(type)) {
        void response.body?.cancel().catch(() => {});
        return json(502, { error: 'The API returned an unexpected response.', reason: 'invalid_upstream_response' });
      }
      const headers = new Headers(response.headers);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
      headers.set('X-Frame-Options', 'DENY');
      // Keep the original byte stream for downloads and on-screen notifications.
      return new Response(response.body, { status: response.status, headers });
    }
    if (!['GET', 'HEAD'].includes(request.method)) return env.ASSETS.fetch(request);
    const path = url.pathname.replace(/\/$/, '') || '/';
    if (path === '/legal') return Response.redirect(new URL('/privacy' + url.search, url), 308);
    // Preserve all legacy entry points, including invite/return query strings and fragments.
    const legacy = path === '/replay' || path === '/ai-reports' ||
      Boolean(subscriptionRedirect(path, url.search)) || Boolean(communityRedirect(new URL(path + url.search, url)));
    const eventPage = eventPageKey(path);
    const challenge = path === '/clubs' && url.searchParams.get('view') === 'challenges';
    if (!challenge && !legacy && !roomPath(path) && !eventPage && !/^\/(?:p|newsletter)\/.+/.test(path)) return env.ASSETS.fetch(request);
    const shell = await env.ASSETS.fetch(new Request(new URL('/link-shell', url), { method: request.method }));
    const headers = new Headers(shell.headers);
    headers.set('X-Robots-Tag', 'noindex');
    // Never reuse a generic shell ETag for separately rewritten previews.
    headers.delete('ETag');
    const page = new Response(shell.body, { status: shell.status, headers });
    if (request.method !== 'GET' || !page.ok ||
      !(page.headers.get('content-type') ?? '').includes('text/html') || typeof HTMLRewriter === 'undefined') return page;

    const card = shareCard(path, url.searchParams) ?? shared;
    let { title, description } = card;
    // Keep the existing public-only lookup. Do not fetch account, ticket, or
    // invite data. The venue in this response is city/country or Online only.
    if (eventPage === 'events/view' && env.API_ORIGIN && env.PROXY_KEY) {
      page.headers.set('Cache-Control', 'no-store');
      try {
        const lookupUrl = new URL('/api/event-card', env.API_ORIGIN);
        lookupUrl.searchParams.set('slug', path.slice(3));
        const lookup = new Request(lookupUrl);
        lookup.headers.set('x-ledgerline-proxy-key', env.PROXY_KEY);
        const res = await fetch(lookup, { signal: AbortSignal.timeout(1200), redirect: 'manual' });
        if (res.ok) {
          const event = await res.json();
          const when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: event.tz || 'UTC' }).format(new Date(event.startsAt));
          if (typeof event.title === 'string' && event.title.trim()) {
            title = event.title.slice(0, 160) + ' | Ledgerline';
            description = [when, event.place].filter(Boolean).join(' · ').slice(0, 200);
          }
        }
      } catch { /* crawler still gets the branded fallback if the API is unavailable */ }
    }
    const set = value => ({ element(el) { el.setAttribute('content', value); } });
    page.headers.delete('Content-Length');
    const image = new URL(shareImage(card), url.origin).href;
    const preview = new HTMLRewriter()
      .on('title', { element(el) { el.setInnerContent(title); } });
    for (const [attr, name, value] of [
      ['property', 'og:title', title], ['name', 'twitter:title', title],
      ['property', 'og:description', description], ['name', 'description', description],
      ['name', 'twitter:description', description], ['property', 'og:image', image],
      ['name', 'twitter:image', image], ['property', 'og:image:alt', card.title],
      ['name', 'twitter:image:alt', card.title],
    ]) preview.on('meta[' + attr + '="' + name + '"]', set(value));
    return preview.transform(page);
  },
};
