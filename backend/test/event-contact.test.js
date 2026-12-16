import test from 'node:test';
import assert from 'node:assert/strict';
import { canContactHost, contactHostForEvent, eventHostConnection } from '../src/event-contact.js';
import { createNotificationApi } from '../src/notifications.js';

test('pending and confirmed guests can contact the host, not visitors or withdrawn guests', () => {
  for (const status of ['pending','going','checked_in','offered','waitlisted']) assert.equal(canContactHost(status), true);
  for (const status of [null,'declined','cancelled']) assert.equal(canContactHost(status), false);
  assert.match(eventHostConnection('$1','$2'), /r\.user_id=\$1 AND e\.host_user_id=\$2/);
  assert.match(eventHostConnection('$1','$2'), /r\.user_id=\$2 AND e\.host_user_id=\$1/);
});

test('host contact looks up the host from the signed-in recipient and event, not caller-supplied user IDs', async () => {
  const calls = [];
  const db = { query: async (sql, args) => { calls.push(args); return { rows: [] }; } };
  assert.equal(await contactHostForEvent(db,'guest','wrong/slug'), null);
  assert.equal(calls.length, 0);
  assert.equal(await contactHostForEvent(db,'guest','meet-123'), null);
  assert.deepEqual(calls, [['guest','meet-123']]);
});

test('event inbox paging is scoped to the recipient, exact event and event notification kinds', async () => {
  const calls = [];
  const handler = createNotificationApi({ query: async (sql, args) => {
    calls.push({sql,args});
    return { rows: Array.from({length:31}, (_, i) => ({id:String(99-i)})) };
  } }, () => ({uid:'guest'})).main;
  const res = { writeHead(status) { this.status=status; }, end(json) { this.body=JSON.parse(json); } };
  await handler({method:'GET',url:'/api/notifications?event=meet-123&before=100'},res);
  assert.equal(res.status,200);
  assert.equal(res.body.items.length,30);
  assert.equal(res.body.next,'70');
  assert.equal(calls.length,1);
  assert.match(calls[0].sql,/n\.user_id=\$1/);
  assert.match(calls[0].sql,/n\.target_url=\$6 AND n\.kind=ANY\(\$7::text\[\]\)/);
  assert.deepEqual(calls[0].args.slice(0,6),['guest',['loss_limit','security','billing'],'100',null,false,'/e/meet-123']);
  assert.ok(calls[0].args[6].includes('event_messages'));
  await handler({method:'GET',url:'/api/notifications?event=wrong%2Fslug'},res);
  assert.equal(res.status,400);
  assert.equal(calls.length,1);
});
