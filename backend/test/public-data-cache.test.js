import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicDataCache } from '../src/public-data-cache.js';
import { createCalendarHandlers } from '../src/calendar.js';

test('public cache deduplicates simultaneous lookups, expires from completion, and retries failures', async () => {
  let clock = 0, calls = 0, resolve;
  const cache = createPublicDataCache({ ttl: 100, now: () => clock });
  const first = cache('same', () => { calls++; return new Promise(done => { resolve = done; }); });
  const second = cache('same', () => assert.fail('duplicate load'));
  assert.equal(first, second);
  await Promise.resolve();
  clock = 150;
  assert.equal(cache('same', () => assert.fail('in-flight load expired')), first);
  resolve('published');
  assert.equal(await first, 'published');
  clock = 249;
  assert.equal(await cache('same', () => assert.fail('settled load expired early')), 'published');
  clock = 250;
  await assert.rejects(cache('same', async () => { throw new Error('outage'); }), /outage/);
  assert.equal(await cache('same', () => { calls++; return 'new'; }), 'new');
  assert.equal(calls, 2);
});

test('retention is bounded and negative lookups can opt out', async () => {
  const cache = createPublicDataCache({ ttl: 500, limit: 2 });
  await cache('a', () => 1);
  await cache('b', () => 2);
  await cache('a', () => assert.fail('expected cache hit'));
  await cache('c', () => 3);
  assert.equal(await cache('b', () => 4), 4);
  assert.equal(await cache('missing', () => null, () => 0), null);
  assert.equal(await cache('missing', () => 'published'), 'published');
});

test('market hours reuse public reference data but still authenticate every request', async t => {
  const previousToken = process.env.UPSTOX_CALENDAR_TOKEN;
  delete process.env.UPSTOX_CALENDAR_TOKEN;
  t.after(() => { if (previousToken !== undefined) process.env.UPSTOX_CALENDAR_TOKEN = previousToken; });
  let clock = Date.parse('2026-12-08T11:00Z'), looked = 0, authenticated = 0;
  const pool = { query: async (sql, args) => {
    assert.match(sql, /FROM exchange_holidays/);
    assert.deepEqual(args, ['2026-12-08']);
    looked++;
    return { rows:[{exchange:'NSE',exception:false}] };
  }};
  const { day } = createCalendarHandlers(pool, (request, response) => {
    authenticated++;
    if (!request.uid) { response.writeHead(401, {}); response.end('{}'); return null; }
    return { uid: request.uid };
  }, { now: () => new Date(clock) });
  const request = async uid => {
    const record = {};
    await day({ uid, url:'/api/calendar/day?date=2026-12-08&view=market' }, {
      writeHead(status, headers) { Object.assign(record, { status, headers }); },
      end(body) { record.body = JSON.parse(body); },
    });
    return record;
  };
  const [one, two, blocked] = await Promise.all([request('one'), request('two'), request(null)]);
  assert.equal(looked, 1);
  assert.equal(authenticated, 3);
  assert.equal(blocked.status, 401);
  assert.equal(one.status, 200);
  assert.equal(one.headers['Cache-Control'], 'no-store');
  assert.deepEqual(one.body, two.body);
  assert.equal(one.body.marketHours.data[0].exchange, 'NSE equities');
  clock += 120_000;
  await request('one');
  assert.equal(looked, 2);
});
