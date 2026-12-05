import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { cleanClock, createClockApi, CLOCK_DEFAULTS } from '../src/clock-prefs.js';

const good = { face: 'analog', hours: 24, seconds: false, places: [{ tz: 'local' }, { tz: 'America/New_York' }, { tz: 'Asia/Tokyo' }] };

test('clock settings accept real choices and refuse the rest', () => {
  assert.deepEqual(cleanClock(good), good);
  for (const bad of [null, [], { ...good, face: 'round' }, { ...good, hours: 13 }, { ...good, seconds: 'yes' }, { ...good, places: [] },
    { ...good, places: Array.from({ length: 5 }, (_, i) => ({ tz: ['UTC', 'Asia/Tokyo', 'Europe/London', 'Asia/Dubai', 'local'][i] })) },
    { ...good, places: [{ tz: 'Mars/Base' }] }, { ...good, places: [{ tz: '../etc' }] }, { ...good, places: [{ tz: 'Asia/Tokyo' }, { tz: 'Asia/Tokyo' }] }]) {
    assert.equal(cleanClock(bad), null);
  }
  assert.deepEqual(cleanClock({ ...good, places: [{ tz: 'Asia/Tokyo', label: '<script>' }] }).places, [{ tz: 'Asia/Tokyo' }]);
});

async function call(handler, uid, method, body) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  Object.assign(request, { url: '/api/clock', method, uid, headers: { 'content-type': 'application/json' } });
  const response = { writeHead(s) { this.status = s; }, end(p) { this.body = JSON.parse(p); } };
  await handler(request, response);
  return response;
}

test('clock settings save per person', { skip: !process.env.STREAK_TEST_DATABASE_URL }, async () => {
  const db = new pg.Client({ connectionString: process.env.STREAK_TEST_DATABASE_URL });
  await db.connect();
  try {
    await db.query('BEGIN');
    const [a, b] = ['clock-a-' + randomUUID(), 'clock-b-' + randomUUID()];
    await db.query('INSERT INTO ledgerline_accounts (firebase_uid) SELECT unnest($1::text[])', [[a, b]]);
    await db.query("INSERT INTO user_profile (user_id, display_name, markets, onboarded_at, streak_exchanges) SELECT unnest($1::text[]),'x',ARRAY['forex'],now(),'{}'", [[a, b]]);
    const api = createClockApi({ query: (...x) => db.query(...x) }, async (r) => ({ uid: r.uid }));
    assert.deepEqual((await call(api, a, 'GET')).body, CLOCK_DEFAULTS);
    assert.equal((await call(api, a, 'PUT', good)).status, 200);
    assert.deepEqual((await call(api, a, 'GET')).body, good);
    assert.deepEqual((await call(api, b, 'GET')).body, CLOCK_DEFAULTS);
    assert.equal((await call(api, a, 'PUT', { ...good, hours: 7 })).status, 400);
    assert.equal((await call(api, 'nobody', 'PUT', good)).status, 409);
  } finally { await db.query('ROLLBACK').catch(() => {}); await db.end(); }
});
