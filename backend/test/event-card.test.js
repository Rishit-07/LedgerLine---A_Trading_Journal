import test from 'node:test';
import assert from 'node:assert/strict';
import { createEventCardHandler } from '../src/events-api.js';

const call = async (pool, url) => {
  const out = {};
  await createEventCardHandler(pool)({ url, headers: {}, socket: {} }, { writeHead(s) { out.status = s; }, end(b) { out.body = JSON.parse(b); } });
  return out;
};

test('event card returns only public preview fields and rejects bad slugs', async () => {
  let sql = '';
  const pool = { query: async (s) => { sql = s; return { rows: [{ title: 'Review night', starts_at: '2026-12-20T13:30:00Z', tz: 'Asia/Kolkata', format: 'in_person', city: 'Mumbai', country: 'India', venue_private: 'secret' }] }; } };
  const ok = await call(pool, '/api/event-card?slug=review-night');
  assert.equal(ok.status, 200);
  assert.deepEqual(Object.keys(ok.body).sort(), ['format', 'place', 'startsAt', 'title', 'tz']);
  assert.match(sql, /visibility='public' AND status='live'/);
  assert.equal((await call(pool, '/api/event-card?slug=../x')).status, 404);
  assert.equal((await call({ query: async () => ({ rows: [] }) }, '/api/event-card?slug=nothing-here')).status, 404);
});
