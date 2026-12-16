import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsStore } from '../src/events.js';

function editor(role, meeting = 'https://example.test/room') {
  const event = {
    id: 'event', slug: 'journal-review', host_user_id: 'host',
    title: 'Journal review', format: 'online', status: 'live',
    meeting_url_private: meeting, starts_at: '2030-01-01T11:00:00Z',
    ends_at: '2030-01-01T12:00:00Z', venue_private: '',
  };
  const updates = [];
  const store = eventsStore(async (sql, params) => {
    if (sql.startsWith('SELECT * FROM events WHERE slug=')) return [event];
    if (sql.startsWith('SELECT role FROM event_roles')) return [{ role }];
    if (sql.startsWith('UPDATE events SET title=')) {
      updates.push({ title: params[1], meeting: params[10] });
      return [{ ...event, title: params[1], meeting_url_private: params[10] }];
    }
    if (sql.includes('event_registrations')) return [];
    assert.fail('Unexpected query: ' + sql);
  });
  return { store, event, updates };
}

test('only the host can set, replace or remove an event meeting link', async () => {
  const { store, event, updates } = editor('co_host');
  const forbidden = { status: 403, message: 'Only the host can change the online meeting link.' };
  await assert.rejects(store.update('cohost', event.slug, { meetingUrl: '' }), forbidden);
  await assert.rejects(store.update('cohost', event.slug, { format: 'in_person', cityKey: 'mumbai-in' }), forbidden);
  assert.deepEqual(updates, []);

  const noLink = editor('co_host', '');
  await assert.rejects(noLink.store.update('cohost', event.slug, { meetingUrl: event.meeting_url_private }), forbidden);
  assert.deepEqual(noLink.updates, []);

  const host = editor('host');
  await host.store.update('host', event.slug, { meetingUrl: '' });
  assert.equal(host.updates[0].meeting, '');
});

test('co-hosts can still edit ordinary details without changing the saved link', async () => {
  const { store, event, updates } = editor('co_host');
  await store.update('cohost', event.slug, { title: 'Updated title' });
  assert.deepEqual(updates, [{ title: 'Updated title', meeting: event.meeting_url_private }]);
});
