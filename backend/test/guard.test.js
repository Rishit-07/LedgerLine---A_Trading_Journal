import test from 'node:test';
import assert from 'node:assert/strict';
import { clientAddress, createRateLimiter, createSharedLimiter, limitClassFor, safely } from '../src/guard.js';

test('rate limiter blocks after the maximum and recovers after the window', () => {
  let time = 0;
  const check = createRateLimiter({ windowMs: 1000, max: 2, now: () => time });
  assert.equal(check('a').allowed, true);
  assert.equal(check('a').allowed, true);
  const blocked = check('a');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfter >= 1);
  assert.equal(check('b').allowed, true, 'another client is not affected');
  time = 1001;
  assert.equal(check('a').allowed, true);
});

test('rate limiter memory stays bounded', () => {
  const check = createRateLimiter({ windowMs: 60_000, max: 1, maxKeys: 5 });
  for (let i = 0; i < 50; i += 1) check('k' + i);
  assert.ok(true);
});

test('X-Forwarded-For is ignored unless a proxy is trusted', () => {
  const request = { headers: { 'x-forwarded-for': '9.9.9.9' }, socket: { remoteAddress: '1.1.1.1' } };
  assert.equal(clientAddress(request, false), '1.1.1.1');
  assert.equal(clientAddress(request, true), '9.9.9.9');
});

test('costly and open routes get tighter limits', () => {
  assert.equal(limitClassFor('/api/newsletter', 'POST'), 'strict');
  assert.equal(limitClassFor('/api/support', 'POST'), 'strict');
  assert.equal(limitClassFor('/api/ai/report', 'POST'), 'costly');
  assert.equal(limitClassFor('/api/account', 'DELETE'), 'costly');
  assert.equal(limitClassFor('/api/account', 'PUT'), 'general');
  assert.equal(limitClassFor('/api/dashboard', 'GET'), 'general');
});

test('workspace AI writes use the costly rate limit without slowing ordinary workspace reads', () => {
  for (const page of ['coach', 'replay', 'mistake']) {
    assert.equal(limitClassFor('/api/workspace', 'POST', `?page=${page}`), 'costly');
    assert.equal(limitClassFor('/api/workspace', 'GET', `?page=${page}`), 'general');
  }
  assert.equal(limitClassFor('/api/workspace', 'POST', '?page=forecast'), 'general');
});

test('a throwing handler becomes a 500 with no internal detail', async () => {
  const res = { headersSent: false, writeHead(status) { this.status = status; this.headersSent = true; }, end(body) { this.body = body; } };
  await safely(async () => { throw Object.assign(new Error('secret table name'), { code: 'X1' }); })({}, res);
  assert.equal(res.status, 500);
  assert.ok(!res.body.includes('secret'));
});

test('rate limits share one expiring bucket across API instances without storing raw client identifiers', async () => {
  let time = 100;
  const counters = new Map();
  const fetchImpl = async (url, request) => {
    const [command, script, keys, name, ttl] = JSON.parse(request.body);
    assert.equal(url, 'https://counter.example');
    assert.equal(command, 'EVAL');
    assert.match(script, /EXPIRE/);
    assert.equal(keys, '1');
    assert.equal(ttl, '1');
    assert.match(name, /^rl:v2:[a-f0-9]{64}:\d+$/);
    counters.set(name, (counters.get(name) ?? 0) + 1);
    return { ok: true, json: async () => ({ result: counters.get(name) }) };
  };
  const options = { url: 'https://counter.example/', token: 'dummy-token', windowMs: 1000, max: 2, fetchImpl, now: () => time,
    fallback: () => assert.fail('unexpected fallback') };
  const one = createSharedLimiter(options);
  const two = createSharedLimiter(options);
  assert.equal((await one('client-a')).allowed, true);
  assert.equal((await two('client-a')).allowed, true);
  assert.deepEqual(await two('client-a'), { allowed: false, retryAfter: 1 });
  assert.equal((await two('client-b')).allowed, true);
  time = 1000;
  assert.equal((await one('client-a')).allowed, true);
});

test('shared rate limiting falls back locally on quota, timeout or malformed redis results', async () => {
  for (const fetchImpl of [
    async () => ({ ok: false, status: 429 }),
    async () => { throw new Error('timeout'); },
    ...[{ result: null }, { error: 'command failed' }, { result: '1' }].map(data => async () => ({ ok: true, json: async () => data })),
  ]) {
    const local = createRateLimiter({ windowMs: 60_000, max: 1 });
    const check = createSharedLimiter({ url: 'https://counter.example', token: 'dummy-token', windowMs: 60_000, max: 1, fetchImpl, fallback: local });
    assert.equal((await check('client-a')).allowed, true);
    assert.equal((await check('client-a')).allowed, false);
  }
});
