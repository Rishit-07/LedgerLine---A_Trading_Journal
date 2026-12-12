// Cloudflare Worker entrypoint: forwards /api/* to the Render backend (API_ORIGIN)
// and serves static assets for all other routes via env.ASSETS.
import { roomPath, communityRedirect } from './src/features/community/routes.js';
import { eventPageKey } from './src/features/events/routes.js';
import { subscriptionRedirect } from './src/features/billing/route.js';

const json = (status, body, extra = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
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
      if ([502, 503, 504].includes(response.status) && !(response.headers.get('content-type') ?? '').includes('json')) {
        console.error('API answered ' + response.status + ' with a non-JSON page (host asleep, deploying or crashed).');
        return json(503, { error: 'The API is starting. Try again in a moment.', reason: 'upstream_waking' }, { 'Retry-After': '5' });
      }
      return response;
    }
    if (!['GET', 'HEAD'].includes(request.method)) return env.ASSETS.fetch(request);
    const path = url.pathname.replace(/\/$/, '') || '/';
    if (path === '/legal') return Response.redirect(new URL('/privacy' + url.search, url), 308);
    // Preserve all legacy entry points, including invite/return query strings and fragments.
    const legacy = path === '/replay' || path === '/ai-reports' ||
      Boolean(subscriptionRedirect(path, url.search)) || Boolean(communityRedirect(new URL(path + url.search, url)));
    const eventPage = eventPageKey(path);
    if (!legacy && !roomPath(path) && !eventPage && !/^\/(?:p|newsletter)\/.+/.test(path)) return env.ASSETS.fetch(request);
    const shell = await env.ASSETS.fetch(new Request(new URL('/link-shell', url), { method: request.method }));
    const headers = new Headers(shell.headers);
    headers.set('X-Robots-Tag', 'noindex');
    // Never reuse a generic shell ETag for separately rewritten previews.
    headers.delete('ETag');
    const page = new Response(shell.body, { status: shell.status, headers });
    // A pasted event link shows the event's title and date. Only the public page path; tickets and Manage never get here.
    if (request.method === 'GET' && eventPage === 'events/view' && env.API_ORIGIN && env.PROXY_KEY && page.ok &&
      (page.headers.get('content-type') ?? '').includes('text/html')) {
      try {
        const lookup = new Request(new URL('/api/event-card?slug=' + path.slice(3), env.API_ORIGIN));
        lookup.headers.set('x-ledgerline-proxy-key', env.PROXY_KEY);
        const res = await fetch(lookup, { signal: AbortSignal.timeout(1200) });
        if (!res.ok) return page;
        const card = await res.json();
        const when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short', timeZone: card.tz || 'UTC' }).format(new Date(card.startsAt));
        const text = (value) => String(value ?? '').slice(0, 200);
        const title = text(card.title) + ' · Ledgerline';
        const description = text(`${when} · ${card.place}`);
        const set = (value) => ({ element(el) { el.setAttribute('content', value); } });
        page.headers.delete('Content-Length');
        return new HTMLRewriter()
          .on('title', { element(el) { el.setInnerContent(title); } })
          .on('meta[property="og:title"]', set(title))
          .on('meta[property="og:description"]', set(description))
          .on('meta[name="description"]', set(description))
          .on('meta[name="twitter:title"]', set(title))
          .on('meta[name="twitter:description"]', set(description))
          .transform(page);
      } catch { return page; }
    }
    return page;
  },
};
