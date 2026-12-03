import { readJson, send } from './http.js';

const DAY = 86_400_000;
const RANGE = [5, 10, 25, 50, 100, 200, 350, 500, 750, 1000, 1500, 2000, 3000, 5000, 7500, 10000, 15000, 30000, 60000, 120000];
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const TELEMETRY = new Set(['/api/admin/analytics', '/api/analytics/page-view']);
const OVERFLOW = 'OTHER|/api/(other)';
const PAGES = new Set([
  '/', '/about', '/support', '/terms', '/privacy', '/cookies', '/auth', '/onboarding', '/streak/share',
  '/streak/invite', '/dashboard', '/billing', '/subscriptions', '/mentor-verification', '/tickets', '/notifications',
  '/mentorship', '/mentor/join', '/journal', '/history', '/forecast', '/calendar', '/sizing', '/clubs',
  '/coach', '/plan', '/mistake', '/reports', '/badges', '/rewards', '/streak', '/messages', '/portfolio',
  '/people', '/spaces', '/settings', '/profile', '/p/*', '/newsletter/*', '/clubs/*', '/spaces/*', '/community/*',
]);
const iso = (ms) => new Date(ms).toISOString();
const dateKey = (ms) => Math.floor(ms / DAY);
const counter = () => ({ requests: 0, serverErrors: 0, clientErrors: 0, histogram: new Float64Array(RANGE.length), lastSeen: 0, lastStatus: null });

function add(row, status, latency, at) {
  row.requests++;
  if (status >= 500) row.serverErrors++;
  else if (status >= 400) row.clientErrors++;
  const index = RANGE.findIndex((max) => latency <= max);
  row.histogram[index < 0 ? RANGE.length - 1 : index]++;
  if (at >= row.lastSeen) { row.lastSeen = at; row.lastStatus = status; }
}

function merge(target, row) {
  target.requests += row.requests;
  target.serverErrors += row.serverErrors;
  target.clientErrors += row.clientErrors;
  if (row.lastStatus !== null && row.lastSeen >= target.lastSeen) { target.lastSeen = row.lastSeen; target.lastStatus = row.lastStatus; }
  for (let i = 0; i < RANGE.length; i++) target.histogram[i] += row.histogram[i];
}

function p95(row) {
  if (!row.requests) return null;
  const target = Math.ceil(row.requests * .95);
  let cumulative = 0;
  for (let i = 0; i < RANGE.length; i++) {
    cumulative += row.histogram[i];
    if (cumulative >= target) return RANGE[i];
  }
  return RANGE.at(-1);
}

// One process, 30 UTC dates, fixed bounds. No request log, IP address, account, raw URL, or body is stored.
export function createSiteAnalytics({ now = Date.now, maxBuckets = 256, topEndpoints = 100 } = {}) {
  const started = Number(now());
  const cap = Number.isSafeInteger(maxBuckets) ? Math.max(1, Math.min(512, maxBuckets)) : 256;
  const top = Number.isSafeInteger(topEndpoints) ? Math.max(1, Math.min(512, topEndpoints)) : 100;
  const routes = new Set();
  const buckets = new Map();
  function registerApiRoutes(paths) {
    for (const path of paths) {
      if (routes.size >= 512) break;
      if (typeof path === 'string' && path.length <= 100 && /^\/api\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(path) && !TELEMETRY.has(path)) routes.add(path);
    }
  }
  function trim(key) {
    for (const other of buckets.keys()) if (other < key - 29 || other > key) buckets.delete(other);
  }
  function day(at) {
    const key = dateKey(at);
    trim(key);
    if (!buckets.has(key)) buckets.set(key, { pages: new Map(), api: new Map(), totals: counter(), truncated: false });
    return buckets.get(key);
  }
  function observeApi({ method, path, status, latencyMs } = {}) {
    if (typeof path !== 'string' || !path.startsWith('/api/') || !Number.isInteger(status) || status < 100 || status > 599 ||
        !Number.isFinite(latencyMs) || latencyMs < 0) return;
    const clean = path.split(/[?#]/, 1)[0];
    if (TELEMETRY.has(clean.replace(/\/+$/, ''))) return;
    const route = routes.has(clean) ? clean : '/api/(unmatched)';
    const methodKey = METHODS.has(method) ? method : 'OTHER';
    const at = Number(now());
    const b = day(at);
    const candidate = methodKey+'|'+route;
    const key = !b.api.has(candidate) && b.api.size >= cap ? OVERFLOW : candidate;
    if (key === OVERFLOW) b.truncated = true;
    if (!b.api.has(key)) b.api.set(key, counter());
    add(b.api.get(key), status, latencyMs, at);
    add(b.totals, status, latencyMs, at);
  }
  async function handlePageView(request, response) {
    if (['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) {
      request.resume();
      return send(response, 403, { error: 'Page views must come from this site.' });
    }
    const { data, error } = await readJson(request, 160);
    if (error) return send(response, error, { error: 'Expected a small JSON page view.' });
    if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== 1 || !PAGES.has(data.route)) {
      return send(response, 400, { error: 'Unknown page route.' });
    }
    const b = day(Number(now()));
    b.pages.set(data.route, (b.pages.get(data.route) ?? 0) + 1);
    response.writeHead(204, { 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin' });
    response.end();
  }
  // The server checks reviewer privileges and the configured MFA policy before calling this handler.
  function handleAnalytics(request, response, { database = 'unknown', checkedAt = null } = {}) {
    const value = new URL(request.url ?? '/api/admin/analytics', 'http://localhost').searchParams.get('days');
    if (value !== null && !['1', '7', '30'].includes(value)) return send(response, 400, { error: 'Days must be 1, 7 or 30.' });
    const windowDays = value === null ? 7 : Number(value);
    const at = Number(now()), current = dateKey(at);
    trim(current);
    const paths = new Map(), apis = new Map(), daily = [], total = counter();
    let pageViews = 0, truncated = false;
    for (let key = current - windowDays + 1; key <= current; key++) {
      const b = buckets.get(key);
      let views = 0;
      if (b) {
        truncated ||= b.truncated;
        for (const [route, count] of b.pages) {
          views += count;
          paths.set(route, (paths.get(route) ?? 0) + count);
        }
        for (const [endpoint, row] of b.api) {
          if (!apis.has(endpoint)) apis.set(endpoint, counter());
          merge(apis.get(endpoint), row);
        }
        merge(total, b.totals);
      }
      pageViews += views;
      daily.push({ day: iso(key * DAY).slice(0, 10), pageViews: views, apiRequests: b?.totals.requests ?? 0, serverErrors: b?.totals.serverErrors ?? 0 });
    }
    const pages = [...paths].map(([route, views]) => ({ route, views })).sort((a, b) => b.views - a.views || a.route.localeCompare(b.route));
    const endpoints = [...apis].map(([key, row]) => {
      const [method, route] = key.split('|');
      return { method, route, requests: row.requests, serverErrors: row.serverErrors, clientErrors: row.clientErrors, p95Ms: p95(row), lastStatus: row.lastStatus, lastSeenAt: iso(row.lastSeen) };
    }).sort((a, b) => b.requests - a.requests || a.route.localeCompare(b.route) || a.method.localeCompare(b.method));
    const known = ['ok', 'unavailable'].includes(database) ? database : 'unknown';
    const checked = typeof checkedAt === 'string' ? Date.parse(checkedAt) : NaN;
    const health = { status: known === 'ok' ? 'ok' : known === 'unavailable' ? 'degraded' : 'unknown',
      checkedAt: Number.isFinite(checked) ? iso(checked) : null, database: known };
    return send(response, 200, { windowDays, collectionStartedAt: iso(started), generatedAt: iso(at),
      totals: { pageViews, apiRequests: total.requests, serverErrors: total.serverErrors, clientErrors: total.clientErrors, p95Ms: p95(total) },
      pages, endpoints: endpoints.slice(0, top), daily, health, truncated: truncated || endpoints.length > top,
    });
  }
  return { registerApiRoutes, observeApi, handlePageView, handleAnalytics };
}
