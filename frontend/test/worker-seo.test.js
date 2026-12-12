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
