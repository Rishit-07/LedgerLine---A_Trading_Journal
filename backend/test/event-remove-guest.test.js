import test from 'node:test';
import assert from 'node:assert/strict';
import { eventsStore } from '../src/events.js';

test('host-only checked-in guest removal preserves history, revokes tickets and offers a freed seat', async () => {
  const id = 'aaaaaaaa-1111-4444-8888-000000000001';
  const checkedInAt = '2026-12-16T10:00:00.000Z';
  const e = { id:'e', slug:'demo', title:'Trade journal workshop', host_user_id:'host', status:'live', ends_at:'2026-12-17T10:00:00.000Z',capacity:1 };
  const reg = { id, status:'checked_in', user_id:'guest', checked_in_at:checkedInAt, google_event_id:'calendar-event' };
  const roles = {host:'host', co:'co_host', staff:'checkin'};
  const calls = [], effects = [];
  const store = eventsStore(async (sql, args) => {
    calls.push({sql,args});
    if (sql.startsWith('SELECT * FROM events')) return [e];
    if (sql.startsWith('SELECT role')) return roles[args[1]] ? [{role:roles[args[1]]}] : [];
    if (sql.startsWith('SELECT * FROM event_registrations')) return args[0] === id ? [reg] : [];
    if (sql.includes("SET status='cancelled', decided_by")) { reg.status='cancelled'; reg.decided_by=args[1]; return []; }
    if (sql.startsWith('SELECT count(*)')) return [{n:0}];
    if (sql.startsWith('SELECT id, user_id')) return [{id:'wait',user_id:'waiter'}];
    return [];
  }, { now:() => new Date('2026-12-16T11:00:00.000Z') });
  for (const [role, status] of [['co',403],['staff',403],['visitor',404]]) {
    await assert.rejects(store.removeGuest(role, 'demo', id, checkedInAt), {status});
  }
  await assert.rejects(store.removeGuest('host', 'demo', id, 'stale'), {status:409});
  assert.ok(!calls.some(c=>c.sql.startsWith('DELETE')));
  assert.deepEqual(await store.removeGuest('host', 'demo', id, checkedInAt), {status:'cancelled'});
  assert.equal(reg.decided_by, 'host');
  assert.equal(reg.checked_in_at, checkedInAt);
  assert.ok(calls.some(c=>c.sql.startsWith('DELETE FROM event_tickets') && c.args[0]===id));
  assert.ok(calls.some(c=>c.sql.includes("SET status='offered'") && c.args[0]==='wait'));
  await assert.rejects(store.removeGuest('host', 'demo', id, checkedInAt), {status:409});
  for (const effect of store.effects) await effect({
    calendar:{remove:(...args)=>effects.push(args)}, notify:(...args)=>effects.push(args),
  });
  assert.deepEqual(effects[0], ['guest','calendar-event']);
  assert.equal(effects.find(c=>c[0]==='guest' && c[1]==='event_updates')?.[2].title, 'Registration removed');
  assert.equal(effects.find(c=>c[0]==='waiter')?.[2].title, 'A place opened for you');
});
