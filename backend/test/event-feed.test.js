import test from 'node:test';
import assert from 'node:assert/strict';
import { icsFeed } from '../src/events-core.js';
import { createEventFeedHandler } from '../src/events-api.js';

const row = { id: 'abc', slug: 'risk-night', title: 'Risk night; bring rules, a pen', about: 'Review trades together.', starts_at: '2026-12-20T13:00:00Z', ends_at: '2026-12-20T15:00:00Z', format: 'in_person', city: 'Bengaluru', country: 'India' };
const reply = () => { const r = { head: null, body: '', writeHead(s, h) { this.status = s; this.head = h; }, end(b) { this.body = b ?? ''; } }; return r; };

test('the feed is a calendar of public events with city level places only', () => {
  const text = icsFeed([row, { ...row, id: 'def', slug: 'online-night', format: 'online', city: null, country: null }], { name: 'Ledgerline events in Bengaluru', origin: 'https://ledgerline.app', now: new Date('2026-12-18T00:00:00Z') });
  assert.match(text, /^BEGIN:VCALENDAR\r\n/); assert.match(text, /END:VCALENDAR\r\n$/);
  assert.equal((text.match(/BEGIN:VEVENT/g) ?? []).length, 2);
  assert.match(text, /X-WR-CALNAME:Ledgerline events in Bengaluru/);
  assert.match(text, /SUMMARY:Risk night\\; bring rules\\, a pen/);
  assert.match(text, /LOCATION:Bengaluru\\, India/); assert.match(text, /LOCATION:Online/);
  assert.match(text, /URL:https:\/\/ledgerline\.app\/e\/risk-night/);
  assert.doesNotMatch(text, /VALARM|meeting/i);
});

test('the feed handler filters by a known city and is public', async () => {
  const calls = [];
  const handler = createEventFeedHandler({ query: async (sql, values) => { calls.push({ sql, values }); return { rows: [row] }; } }, { now: () => new Date('2026-12-18T00:00:00Z') });
  const all = reply(); await handler({ url: '/api/event-feed', headers: {}, socket: { remoteAddress: '1.1.1.1' } }, all);
  assert.equal(all.status, 200); assert.match(all.head['Content-Type'], /^text\/calendar/); assert.equal(calls[0].values[0], null);
  assert.match(calls[0].sql, /visibility='public' AND e\.status='live'/);
  const blr = reply(); await handler({ url: '/api/event-feed?city=bengaluru', headers: {}, socket: { remoteAddress: '1.1.1.2' } }, blr);
  assert.equal(blr.status, 200); assert.equal(calls[1].values[0], 'Bengaluru'); assert.match(blr.body, /Ledgerline events in Bengaluru/);
  const bad = reply(); await handler({ url: '/api/event-feed?city=Atlantis', headers: {}, socket: { remoteAddress: '1.1.1.3' } }, bad);
  assert.equal(bad.status, 404);
});
