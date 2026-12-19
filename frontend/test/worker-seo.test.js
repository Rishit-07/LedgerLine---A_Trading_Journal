import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';

const origin = 'https://ledgerline.example';
const env = { ASSETS: {
  fetch(request) {
    const path = new URL(request.url).pathname;
    const body = request.method === 'HEAD' ? null : path;
    return new Response(body, {
      status: path === '/not-a-route' ? 404 : 200, headers: { 'Content-Type': 'text/html' },
    });
  },
} };
const visit = (path, method) => worker.fetch(new Request(origin + path, { method }), env);

test('public and fixed routes go to their own static shell, not the generic fallback', async () => {
  for (const path of ['/', '/about', '/auth', '/dashboard', '/admin/users', '/streak/share']) {
    const response = await visit(path + '?example=1');
    assert.equal(response.status, 200);
    assert.equal(await response.text(), path);
  }
  assert.equal((await visit('/not-a-route')).status, 404);
});

test('dynamic links and legacy entries open the generic noindex shell at their original URL', async () => {
  for (const path of ['/e/example-event', '/e/example-event/manage', '/e/example-event/t/1234567890123456789012',
    '/p/example', '/newsletter/latest', '/billing?term=yearly', '/mentor-spaces', '/ai-reports']) {
    const response = await visit(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.equal(response.headers.get('location'), null);
    assert.equal(await response.text(), '/link-shell');
  }
  const head = await visit('/e/example-event', 'HEAD');
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('x-robots-tag'), 'noindex');
});

test('legal alias issues a permanent redirect to Privacy on the same origin', async () => {
  const response = await visit('/legal?original=1');
  assert.equal(response.status, 308);
  assert.equal(response.headers.get('location'), origin + '/privacy?original=1');
});

test('shared links get server-rendered category metadata without leaking parameters', async t => {
  const rules = new Map();
  class Rewriter {
    on(selector, handler) { rules.set(selector, handler); return this; }
    transform(response) { return response; }
  }
  const original = globalThis.HTMLRewriter;
  globalThis.HTMLRewriter = Rewriter;
  t.after(() => { globalThis.HTMLRewriter = original; });
  const record = needle => {
    for (const [selector, handler] of rules) if (selector.includes(needle)) {
      let observed;
      handler.element({ setAttribute: (_, value) => { observed = value; }, setInnerContent: value => { observed = value; } });
      return observed;
    }
  };
  assert.equal(await (await visit('/clubs?view=challenges&topic=123')).text(), '/link-shell');
  assert.equal(record('og:title'), 'Trading challenge | Ledgerline');
  assert.equal(record('og:image"'), origin + '/share-previews/challenge.png');
  assert.equal(await (await visit('/p/example-person')).text(), '/link-shell');
  assert.equal(record('og:title'), 'Shared trading portfolio | Ledgerline');
  await visit('/e/public-event/t/1234567890123456789012');
  assert.equal(record('og:title'), 'Shared link | Ledgerline');
  assert.doesNotMatch(record('og:description'), /public-event|123456/);
});

test('event preview uses only the public card lookup and falls back on not found', async t => {
  let title, lookup, available = true;
  const originals = { HTMLRewriter: globalThis.HTMLRewriter, fetch: globalThis.fetch };
  globalThis.HTMLRewriter = class {
    on(selector, handler) {
      if (selector === 'title') handler.element({ setInnerContent: value => { title = value; } });
      return this;
    }
    transform(page) { return page; }
  };
  globalThis.fetch = async request => {
    lookup = request;
    return available ? Response.json({ title: 'Review night', startsAt: '2026-12-20T09:00:00Z',
      tz: 'Asia/Kolkata', place: 'Bengaluru, India' }) : new Response(null, { status: 404 });
  };
  t.after(() => Object.assign(globalThis, originals));
  const workerEnv = { ...env, API_ORIGIN: 'https://api.example', PROXY_KEY: 'unit-test-proxy' };
  const open = path => worker.fetch(new Request(origin + path), workerEnv);
  const page = await open('/e/review-night?ticket=private');
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.equal(title, 'Review night | Ledgerline');
  assert.equal(lookup.url, 'https://api.example/api/event-card?slug=review-night');
  assert.equal(lookup.headers.has('cookie'), false);
  available = false;
  await open('/e/not-public');
  assert.equal(title, 'Events | Ledgerline');
  lookup = null;
  await open('/e/review-night/manage');
  assert.equal(lookup, null);
});

test('API proxy suppresses unexpected documents without breaking downloads or streams', async t => {
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; });
  const proxyEnv = { ...env, API_ORIGIN: 'https://api.example', PROXY_KEY: 'unit-test-proxy' };
  const forward = (type, status = 200, body = 'fixture') => {
    globalThis.fetch = async () => new Response(body, { status, headers: { 'content-type': type } });
    return worker.fetch(new Request(origin + '/api/test'), proxyEnv);
  };
  const unexpected = await forward('text/html', 200, '<html>Private host error page</html>');
  assert.equal(unexpected.status, 502);
  assert.equal((await unexpected.json()).reason, 'invalid_upstream_response');
  assert.equal((await forward('text/html', 503)).headers.get('retry-after'), '5');
  for (const type of ['application/json', 'application/zip', 'text/calendar; charset=utf-8', 'text/event-stream']) {
    const response = await forward(type);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), type);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(await response.text(), 'fixture');
  }
  assert.equal((await forward('text/plain', 204, null)).status, 204);
});
