import test from 'node:test';
import assert from 'node:assert/strict';
import { eventGeocoder } from '../src/event-geocoder.js';
import { renderEventMail } from '../src/event-mail.js';

test('venue lookup is opt-in, sends only explicit search inputs, and returns clean pin/address pairs', async () => {
  const disabled = eventGeocoder({ env: {}, fetcher: () => assert.fail('must not use a public geocoder') });
  assert.equal(disabled.enabled, false);
  await assert.rejects(disabled.find({ action: 'findVenue', query: 'Venue' }), { status: 503 });
  const sent = [];
  const enabled = eventGeocoder({ env: { EVENT_GEOAPIFY_KEY: 'test-only' }, fetcher: async (url) => {
    sent.push(new URL(url));
    return { ok: true, json: async () => ({ results: [{ lat: 12.97912, lon: 77.59125, formatted: 'Cubbon Park, Bengaluru', ignored: 'ignored' }, { lat: '0', lon: 1, formatted: 'ignore' }] }) };
  }});
  const { matches } = await enabled.find({ action: 'findVenue', query: 'Cubbon Park & cafe', cityKey: 'bengaluru-in', meetingUrl: 'https://example.com/not-shared' });
  assert.deepEqual(matches, [{ pin: { lat: 12.97912, lon: 77.59125 }, address: 'Cubbon Park, Bengaluru', name: '' }]);
  assert.equal(sent[0].hostname, 'api.geoapify.com');
  assert.equal(sent[0].searchParams.get('text'), 'Cubbon Park & cafe');
  assert.equal(sent[0].searchParams.get('meetingUrl'), null);
  await enabled.find({ action: 'lookupVenue', pin: matches[0].pin });
  assert.equal(sent[1].pathname, '/v1/geocode/reverse');
  assert.equal(sent[1].searchParams.get('lon'), '77.59125');
  await assert.rejects(enabled.find({ action: 'lookupVenue', pin: { lat: 89, lon: 1 } }), { status: 400 });
});

test('online RSVP mail hides the meeting until confirmation and never shows a door QR', async () => {
  const e = { slug: 'online-rsvp', title: 'Online test', tz: 'UTC', format: 'online', meeting_url_private: 'https://meet.example.com/guest', starts_at: '2027-01-02T12:00:00Z', ends_at: '2027-01-02T13:00:00Z' };
  const opts = { origin: 'https://ledgerline.example', ticket: { token: 'not-for-online', code: 'TEST12' } };
  const pending = await renderEventMail('requested', e, opts);
  const approved = await renderEventMail('approved', e, opts);
  assert.ok(!pending.text.includes(e.meeting_url_private) && !pending.html.includes(e.meeting_url_private));
  assert.ok(approved.html.includes(e.meeting_url_private) && approved.text.includes('Join meeting'));
  assert.equal(approved.attachments.length, 0);
  assert.doesNotMatch(approved.html, /Show this at the door|TEST12/);
});
