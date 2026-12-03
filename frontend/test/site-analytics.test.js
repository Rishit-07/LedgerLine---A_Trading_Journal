import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// The consent module imports its CSS in the browser. This suite exercises its storage contract without Vite.
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('/consent.css')) return { format: 'module', shortCircuit: true, source: '' };
    return nextLoad(url, context);
  },
});
const { siteRouteFamily, startSiteAnalytics } = await import('../src/site-analytics.js');
const { allowsAnalytics, allowsPreferences } = await import('../src/consent.js');

test('maps only approved routes and never returns dynamic parts or credentials', () => {
  assert.equal(siteRouteFamily('/'), '/');
  assert.equal(siteRouteFamily('/journal/'), '/journal');
  assert.equal(siteRouteFamily('/p/private-person-name'), '/p/*');
  assert.equal(siteRouteFamily('/newsletter/confirm'), '/newsletter/*');
  assert.equal(siteRouteFamily('/clubs/room-id'), '/clubs/*');
  assert.equal(siteRouteFamily('/spaces/room-id'), '/spaces/*');
  assert.equal(siteRouteFamily('/community/room-id'), '/community/*');
  for (const path of ['/admin', '/admin/users', '/replay', '/legal', '/api/health', '/unknown', '/p/foo/bar', '/auth?token=x', '/portfolio#private', 'https://example.invalid/']) {
    assert.equal(siteRouteFamily(path), null, path);
  }
});

test('requires new purpose consent; sends one stripped event per pathname navigation', async () => {
  let saved = null;
  let locationUrl = new URL('https://ledgerline.test/journal?account=123#date');
  const calls = [];
  const browser = new EventTarget();
  const move = (url) => { locationUrl = new URL(url, locationUrl); };
  for (const [key, value] of Object.entries({
    localStorage: { getItem: () => JSON.stringify(saved) },
    window: browser,
    location: { get pathname() { return locationUrl.pathname; } },
    history: { pushState: (_state, _title, url) => move(url), replaceState: (_state, _title, url) => move(url) },
    fetch: async (...args) => { calls.push(args); return {}; },
  })) Object.defineProperty(globalThis, key, { configurable: true, value });
  const change = (value) => { saved = value; browser.dispatchEvent(new Event('ledgerline-consent')); };
  const step = () => Promise.resolve();
  const routes = () => calls.map(([, init]) => JSON.parse(init.body).route);

  saved = { v: 1, choice: 'all' };
  assert.equal(allowsPreferences(), true);
  assert.equal(allowsAnalytics(), false);
  startSiteAnalytics();
  assert.deepEqual(calls, []);
  change({ v: 1, choice: 'essential' });
  assert.equal(allowsAnalytics(), false);
  assert.deepEqual(calls, []);
  change({ v: 1, choice: 'all', analytics: { version: 1, allowed: true } });
  assert.equal(allowsPreferences(), true);
  assert.deepEqual(routes(), ['/journal']);
  change(saved);
  history.replaceState(null, '', '/journal?trade=secret#another');
  await step();
  assert.deepEqual(routes(), ['/journal']);
  history.pushState(null, '', '/p/some-private-slug?query=secret#token');
  await step();
  assert.deepEqual(routes(), ['/journal', '/p/*']);
  history.pushState(null, '', '/p/different-private-slug');
  await step();
  assert.deepEqual(routes(), ['/journal', '/p/*', '/p/*']);
  move('/journal');
  browser.dispatchEvent(new Event('popstate'));
  await step();
  assert.deepEqual(routes(), ['/journal', '/p/*', '/p/*', '/journal']);
  history.pushState(null, '', '/admin/users');
  await step();
  assert.equal(calls.length, 4);
  change({ v: 1, choice: 'all', analytics: { version: 1, allowed: false } });
  history.pushState(null, '', '/history');
  await step();
  assert.equal(calls.length, 4);
  assert.equal(allowsPreferences(), true);
  assert.equal(allowsAnalytics(), false);
  for (const [url, init] of calls) {
    assert.equal(url, '/api/analytics/page-view');
    assert.equal(init.method, 'POST');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.deepEqual(Object.keys(JSON.parse(init.body)), ['route']);
    assert.doesNotMatch(init.body, /private|secret|token|account/i);
  }
});
