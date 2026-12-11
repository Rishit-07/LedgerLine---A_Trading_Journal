import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHealthHandlers } from '../src/health.js';

function response() {
  return {
    writeHead(code, headers) { Object.assign(this, { code, headers }); },
    end(body) { this.body = JSON.parse(body); },
  };
}

test('routine health checks never query Postgres, even during an outage', () => {
  let queries = 0;
  const health = createHealthHandlers({
    query() { queries++; throw new Error('offline'); },
    imageScreeningStatus: () => 'ready',
  });
  for (let i = 0; i < 100; i++) {
    const res = response();
    health.live({}, res);
    assert.equal(res.code, 200);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.deepEqual(res.body, { status: 'ok', check: 'process', sharedImageScreening: 'ready' });
  }
  assert.equal(queries, 0);
});

test('readiness samples Postgres only on demand, sharing recent and concurrent checks', async () => {
  let queries = 0, now = 0, online = true;
  const samples = [];
  const health = createHealthHandlers({
    async query() { queries++; if (!online) throw new Error('secret database error'); },
    now: () => now,
    onCheck: (sample) => samples.push(sample),
  });
  assert.equal((await health.checkDatabase()).database, 'ok'); // Startup check
  const recent = response();
  await health.ready({}, recent);
  assert.equal(recent.code, 200);
  assert.equal(recent.body.check, 'database');
  assert.equal(queries, 1);
  online = false;
  now += 60_000;
  const responses = Array.from({ length: 20 }, response);
  await Promise.all(responses.map((res) => health.ready({}, res)));
  assert.equal(queries, 2);
  assert.equal(samples.length, 2);
  for (const res of responses) {
    assert.equal(res.code, 503);
    assert.deepEqual(res.body, {
      status: 'database unavailable', check: 'database', checkedAt: new Date(now).toISOString(),
    });
  }
  online = true;
  now += 60_000;
  const recovered = response();
  await health.ready({}, recovered);
  assert.equal(queries, 3);
  assert.equal(recovered.code, 200);
});
