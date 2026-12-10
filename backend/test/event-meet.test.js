import test from 'node:test';
import assert from 'node:assert/strict';
import { requestGoogleMeet, hostCalendarEventId } from '../src/event-meet.js';

const base = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const event = { id: 'test', host_google_event_id: 'previouscalendarevent', slug: 'test-event', title: 'Test Event', about: 'About', starts_at: '2030-01-01T00:00:00Z', ends_at: '2030-01-01T01:00:00Z', tz: 'UTC' };
const link = 'https://meet.google.com/abc-defg-hij';
const googleMeet = (uri = link) => ({ conferenceSolution: { key: { type: 'hangoutsMeet' } }, entryPoints: [{ entryPointType: 'video', uri }] });
const run = (fetchImpl, e = event) => requestGoogleMeet({ base, fetchImpl, token: 'private', event: e, origin: 'https://ledgerline.test' });

test('Meet patches rather than duplicates an existing host Calendar entry; there are no attendees or invitations', async () => {
  let record = { id: event.host_google_event_id, etag: '"1"' };
  const fetch = async (url, options) => {
    if (options.method === 'GET') return Response.json(record);
    assert.equal(options.method, 'PATCH');
    const params = new URL(url).searchParams;
    assert.equal(params.get('sendUpdates'), 'none');
    assert.equal(params.get('conferenceDataVersion'), '1');
    assert.equal(options.headers['If-Match'], '"1"');
    const patch = JSON.parse(options.body);
    assert.equal(patch.attendees, undefined);
    assert.equal(patch.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
    record = { ...record, ...patch, conferenceData: googleMeet() };
    return Response.json(record);
  };
  assert.deepEqual(await run(fetch), { status: 'ready', meetingUrl: link, created: false });
  const retryMethods = [];
  assert.equal((await run((u, options) => { retryMethods.push(options.method); return fetch(u, options); })).meetingUrl, link);
  assert.deepEqual(retryMethods, ['GET']);
  assert.match(hostCalendarEventId(event.id), /^[0-9a-v]+$/);
});

test('Meet refuses to modify a Calendar entry with attendees or a non-Google conference', async () => {
  for (const rec of [{ attendees: [{ email: 'outside@example.test' }] }, { conferenceData: { conferenceSolution: { key: { type: 'addOn' } } } }]) {
    await assert.rejects(run(async (url, options) => {
      assert.equal(options.method, 'GET'); return Response.json(rec);
    }), { status: 409 });
  }
});

test('Meet never returns a video URI that is not on the canonical Meet origin', async () => {
  for (const unsafe of ['https://meet.google.com.evil.test/abc-defg-hij', 'https://user@meet.google.com/abc-defg-hij', 'http://meet.google.com/abc-defg-hij', 'https://meet.google.com/abc-defg-hij?token=private']) {
    await assert.rejects(run(async (url, opts) => Response.json({ conferenceData: googleMeet(unsafe) })), { status: 502 });
  }
});

test('failed conference retries make the same replacement request rather than generating duplicates', async () => {
  const fail = { conferenceData: { createRequest: { requestId: 'failed-id', conferenceSolutionKey: { type: 'hangoutsMeet' }, status: { statusCode: 'failure' } } } };
  const ids = [];
  const fetch = async (url, options) => {
    if (options.method === 'GET') return Response.json(fail);
    assert.equal(options.method, 'PATCH');
    const request = JSON.parse(options.body).conferenceData.createRequest;
    ids.push(request.requestId);
    return Response.json({ conferenceData: { createRequest: { ...request, status: { statusCode: 'pending' } } } });
  };
  const results = await Promise.all([run(fetch), run(fetch)]);
  assert.ok(results.every((r) => r.status === 'pending'));
  assert.notEqual(ids[0], 'failed-id');
  assert.equal(ids[0], ids[1]);
});
