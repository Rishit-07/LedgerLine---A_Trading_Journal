import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const worker = readFileSync(new URL('../public/firebase-messaging-sw.js', import.meta.url), 'utf8');
const origin = 'https://ledgerline.example';
function loadWorker(fetch) {
  const handlers = {};
  runInNewContext(worker, {
    self: { location: { origin }, addEventListener: (name, fn) => { handlers[name] = fn; } },
    fetch, Response, URL,
  });
  return handlers;
}

function intercept(handlers, route, mode = 'navigate', method = 'GET') {
  let response;
  handlers.fetch({ request: { url: new URL(route, origin).href, mode, method },
    respondWith: value => { response = value; },
  });
  return response;
}

test('offline fallback contains no account data and only handles document GETs', async () => {
  const handlers = loadWorker(() => Promise.reject(new TypeError('Failed to fetch')));
  const fallback = await intercept(handlers, '/journal?view=open');
  assert.equal(fallback.status, 503);
  assert.equal(fallback.headers.get('cache-control'), 'no-store');
  assert.match(await fallback.text(), /You’re offline.*Try again/s);
  for (const [route,mode,method] of [
    ['/api/trades','navigate','GET'], ['/assets/app.js','cors','GET'],
    ['/journal','navigate','POST'], ['/api','navigate','GET'],
    ['/metatrader/LedgerlineMT5.mq5','navigate','GET'],
    ['https://other.example/journal','navigate','GET'],
  ]) assert.equal(intercept(handlers,route,mode,method),undefined);
});

test('online responses pass through and push handlers remain installed', async () => {
  const page = new Response('live page', { status: 401 });
  const handlers = loadWorker(async () => page);
  assert.equal(await intercept(handlers, '/history'),page);
  assert.equal(typeof handlers.push, 'function');
  assert.equal(typeof handlers.notificationclick, 'function');
});
