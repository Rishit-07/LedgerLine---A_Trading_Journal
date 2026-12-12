import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createEventsApi } from '../src/events-api.js';
import { eventReportQueue, reviewEventReport, submitEventReport } from '../src/event-moderation.js';

const id = 'c6ac13af-164d-4d93-a545-17067d9d65bf';

test('only an eligible reviewer can read or update event reports', async () => {
  for (const method of ['GET', 'POST']) {
    const request = Object.assign(Readable.from([]), { method, url: '/api/events?scope=moderation' });
    let output;
    const handler = createEventsApi({ connect() { assert.fail('should not open a database'); } },
      async () => ({ uid: 'attendee', email: 'not-reviewer@example.test', email_verified: true }));
    await handler(request, { writeHead(status) { output = status; }, end() {} });
    assert.equal(output, 403);
  }
});

test('validates a report before SQL and does not duplicate an open report', async () => {
  const event = { id, title: 'A reported event' };
  const noQuery = () => assert.fail('invalid reports must not use SQL');
  for (const data of [{ category: '__proto__' }, { category: 'other', reason: ' < > ' }, { category: 'spam', reason: 'x'.repeat(501) }]) {
    await assert.rejects(submitEventReport(noQuery, event, 'member', data), { status: 400 });
  }
  const output = await submitEventReport(async (sql, params) => {
    assert.match(sql, /ON CONFLICT\(event_id, reporter_id\) WHERE status='open'/);
    assert.deepEqual(params, [id, 'member', 'A reported event', 'spam', 'Suspicious request']);
    return [];
  }, event, 'member', { category: 'spam', reason: '  Suspicious request  ' });
  assert.deepEqual(output, { reported: true, alreadyOpen: true });
});

test('queue is bounded and does not select reporter or attendee data', async () => {
  const results = Array.from({length:26}, (_, i) => ({id:String(i)}));
  const output = await eventReportQueue(async (sql, params) => {
    assert.doesNotMatch(sql, /reporter_id|event_registrations|venue_private|meeting_url/);
    assert.match(sql, /LIMIT 26/);
    assert.deepEqual(params, ['open', null]);
    return results;
  }, new URLSearchParams());
  assert.equal(output.reports.length, 25);
  assert.equal(output.before, '24');
  await assert.rejects(eventReportQueue(() => assert.fail(), new URLSearchParams('before=bad')), { status: 400 });
});

test('audit records a discovery override without copying the sensitive report reason', async () => {
  const calls = [];
  const out = await reviewEventReport(async (sql, params) => {
    calls.push({ sql, params });
    return [{ event_id: 'event-id', status: 'open', reason: 'must not be copied' }];
  }, 'reviewer', { action: 'exclude', id });
  assert.deepEqual(out, { ok: true });
  assert.match(calls[1].sql, /events.*FOR UPDATE/);
  assert.match(calls[2].sql, /event_reports.*FOR UPDATE/);
  assert.match(calls[3].sql, /UPDATE events SET excluded_from_discovery/);
  assert.deepEqual(calls[4].params, ['reviewer', 'event_report_exclude', id, '{"eventId":"event-id","previousStatus":"open"}']);
});
