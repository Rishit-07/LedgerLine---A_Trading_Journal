/* Request guards shared by the HTTP server: rate limiting, client address, safe handler wrapper.
   Kept free of database and Firebase imports so it can be unit tested. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { send } from './http.js';
import { reportError } from './error-report.js';

/** Fixed-window counter per key. In memory, so it limits one server process; use the host's limiter for several. */
export function createRateLimiter({ windowMs, max, now = Date.now, maxKeys = 10_000 }) {
  const hits = new Map();
  return function check(key) {
    const time = now();
    let entry = hits.get(key);
    if (!entry || entry.reset <= time) {
      if (hits.size >= maxKeys) {
        for (const [k, v] of hits) if (v.reset <= time) hits.delete(k);
        if (hits.size >= maxKeys) hits.delete(hits.keys().next().value);
      }
      entry = { count: 0, reset: time + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    return { allowed: entry.count <= max, retryAfter: Math.max(1, Math.ceil((entry.reset - time) / 1000)) };
  };
}

// Give each new counter an expiry atomically with its first increment.
const SHARED_LIMIT_SCRIPT = "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end; return n";

/** Shared limits across servers and restarts, using Upstash Redis over HTTPS (no extra package).
    If the store is unreachable it falls back to the in-memory limiter, so the API never goes down with it. */
export function createSharedLimiter({ url, token, windowMs, max, fallback, fetchImpl = fetch, now = Date.now }) {
  const ttl = Math.ceil(windowMs / 1000);
  return async function check(key) {
    const time = now();
    const slot = Math.floor(time / windowMs);
    const name = 'rl:v2:' + createHmac('sha256', token).update(key).digest('hex') + ':' + slot;
    try {
      const response = await fetchImpl(url.replace(/\/$/, ''), {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(['EVAL', SHARED_LIMIT_SCRIPT, '1', name, String(ttl)]),
        signal: AbortSignal.timeout(800),
      });
      if (!response.ok) throw new Error('store');
      const { result, error } = await response.json();
      if (error || !Number.isSafeInteger(result) || result < 1) throw new Error('invalid counter');
      return { allowed: result <= max, retryAfter: Math.max(1, Math.ceil(((slot + 1) * windowMs - now()) / 1000)) };
    } catch {
      return fallback(key);
    }
  };
}

// Only our Cloudflare forwarder may supply LedgerLine-specific network metadata.
export function trustedProxyMetadata(request, env = process.env) {
  if (!env.PROXY_KEY) return null;
  const headers = request.headers;
  const sent = Buffer.from(String(headers['x-ledgerline-proxy-key'] ?? ''));
  const expected = Buffer.from(env.PROXY_KEY);
  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) return null;
  return {
    ip: String(headers['x-ledgerline-client-ip'] ?? '').trim().slice(0, 64),
    city: headers['x-ledgerline-city'],
    country: headers['x-ledgerline-country'],
  };
}

/** The client address. X-Forwarded-For is only believed when TRUST_PROXY=true (the server sits behind a proxy). */
export function clientAddress(request, trustProxy = process.env.TRUST_PROXY === 'true', env = process.env) {
  const forwardedIp = trustedProxyMetadata(request, env)?.ip;
  if (forwardedIp) return forwardedIp;
  if (trustProxy) {
    const forwarded = String(request.headers['x-forwarded-for'] ?? '').split(',').pop().trim();
    if (forwarded) return forwarded;
  }
  return request.socket?.remoteAddress ?? 'unknown';
}

/** Routes that cost money, send email or are open to anyone get tighter limits than ordinary reads. */
export const LIMITS = {
  strict: { windowMs: 60_000, max: 5 },
  costly: { windowMs: 60_000, max: 20 },
  general: { windowMs: 60_000, max: 240 },
};
const workspaceAiPages = new Set(['coach', 'replay', 'mistake']);
export function limitClassFor(pathname, method, query = '') {
  // The current Coach, trade reviews and mistake insights are workspace POST actions.
  // Keep ordinary workspace navigation and writes on the existing general limit.
  if (pathname === '/api/workspace' && method === 'POST' && workspaceAiPages.has(new URLSearchParams(query).get('page'))) return 'costly';
  if (pathname === '/api/newsletter' || pathname === '/api/support') return 'strict';
  if (pathname.endsWith('/webhook')) return 'general';
  if (pathname === '/api/ai/report' || pathname.startsWith('/api/billing/checkout') || pathname === '/api/mentor-verification'
    || pathname === '/api/account/export' || (pathname === '/api/account' && method === 'DELETE')
    || pathname === '/api/profile-picture') return 'costly';
  if (pathname === '/api/community-feed' && method === 'POST') return 'costly';
  if ((pathname === '/api/mentorship' || pathname === '/api/mentor-tools') && method === 'POST') return 'costly';
  if (pathname === '/api/not-found' || pathname === '/api/metatrader/pair') return 'strict';
  if (pathname === '/api/analytics/page-view') return 'costly';
  if ((pathname === '/api/billing-admin' || pathname === '/api/admin-users') && method === 'POST') return 'costly';
  if ((pathname === '/api/metatrader' || pathname === '/api/metatrader/ingest') && method === 'POST') return 'costly';
  if (pathname === '/api/newsletter/events') return 'general';
  if (pathname.startsWith('/api/newsletter/') || pathname === '/api/newsletter-admin') return 'costly';
  if ((pathname === '/api/tickets' || pathname === '/api/ticket-files' || pathname === '/api/sessions') && method === 'POST') return 'costly';
  if (pathname === '/api/rewards/certificate' || (pathname === '/api/rewards' && method === 'POST')) return 'costly';
  if (pathname.startsWith('/api/coach') || pathname.startsWith('/api/mfa/')) return 'costly';
  // Passkey sign-in is open to anyone, so it gets the tighter limit; the account-management calls need a signed-in person.
  if (pathname.startsWith('/api/passkeys/') && pathname !== '/api/passkeys/available') return 'costly';
  return 'general';
}

/** Run a route handler so a thrown error or rejected promise becomes a 500 instead of an unhandled rejection. */
export function safely(handler) {
  return async (request, response) => {
    try {
      await handler(request, response);
    } catch (error) {
      console.error('A request failed (' + (error?.code ?? error?.name ?? 'unknown error') + ').');
      reportError(error, 'request');
      if (!response.headersSent) send(response, 500, { error: 'Something went wrong. Try again in a moment.' });
      else response.end();
    }
  };
}
