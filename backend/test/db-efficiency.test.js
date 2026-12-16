import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import pg from 'pg';
import { createChat } from '../src/chat.js';
import { applyChatEventSchema } from './helpers/chat-event-schema.js';
import { toolUsage, usedSql, monthStart, threeDayStart, featureWindowStart } from '../src/usage-limits.js';

const wasm = process.env.PERFORMANCE_TEST_PGLITE;
const local = process.env.RUN_LOCAL_ENCRYPTION_DB_TEST === '1';
const skip = !wasm && !local;
async function database(t) {
  if (wasm) {
    const { PGlite } = await import(pathToFileURL(wasm).href);
    const db = new PGlite();
    t.after(() => db.close());
    return db;
  }
  const db = new pg.Client({ connectionString: 'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test' });
  await db.connect();
  const schema = 'perf_' + randomUUID().replaceAll('-', '');
  t.after(async () => { await db.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); await db.end(); });
  await db.query('CREATE SCHEMA ' + schema + '; SET search_path TO ' + schema);
  return { exec: s => db.query(s), query: db.query.bind(db) };
}
const migration = name => readFile(new URL('../../database/migrations/' + name + '.sql', import.meta.url), 'utf8');
const request = async (handler, uid, url, data) => {
  const req = Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []);
  Object.assign(req, { uid, url, method: data ? 'POST' : 'GET', headers: {'content-type':'application/json'} });
  let status, result;
  await handler(req, { writeHead(code) { status = code; }, end(value) { result = JSON.parse(value); } });
  return { status, result };
};

test('unread badge is a single count query and invite checking/inserts stay constant as a group grows', { skip }, async t => {
  const db = await database(t);
  await db.exec(`
    CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
    CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea);
    CREATE TABLE streak_friends(user_id text, friend_user_id text, status text);
    CREATE TABLE club_members(user_id text, club_id uuid);
    CREATE TABLE space_members(user_id text, space_id uuid);
    CREATE TABLE spaces(id uuid PRIMARY KEY, owner_id text);
    CREATE TABLE space_memberships(space_id uuid, student_id text, status text);
    INSERT INTO ledgerline_accounts VALUES('alice'),('bob'),('carol'),('frank'),('out');
    INSERT INTO streak_friends VALUES ('alice','bob','active'),('carol','alice','active');
  `);
  for (const file of ['027_support_tickets','058_chat','067_chat_message_replies','091_chat_moderation','092_personal_chat_clear']) await db.exec(await migration(file));
  await applyChatEventSchema(db.query.bind(db));
  const calls = [];
  const query = async (sql, params) => { calls.push(sql); return db.query(sql, params); };
  const notices = [];
  const { handler } = createChat({ query, connect:async()=>({query,release(){}}) }, {
    authenticate:async req=>({uid:req.uid}), now:()=>1, notify:async to=>{ notices.push(to); },
  });
  const get = suffix => request(handler,'alice','/api/chat'+suffix);
  const post = (action, args) => request(handler,'alice','/api/chat',{action,...args});
  const one = await post('group_create',{title:'Single member',members:['bob']});
  assert.equal(one.status,201);
  const singleCalls = calls.length;
  calls.length = 0;
  const two = await post('group_create',{title:'Two members',members:['bob','carol','carol','alice']});
  assert.equal(two.status,201);
  assert.equal(calls.length,singleCalls);
  const group = two.result.id;
  const { rows } = await db.query('SELECT user_id,role,status FROM chat_members WHERE conversation_id=$1 ORDER BY user_id',[group]);
  assert.deepEqual(rows,[{user_id:'alice',role:'owner',status:'active'},{user_id:'bob',role:'member',status:'request'},{user_id:'carol',role:'member',status:'request'}]);
  assert.equal((await post('group_create',{title:'Unknown person',members:['bob','out']})).status,403);
  await db.exec("INSERT INTO chat_blocks VALUES ('carol','alice')");
  assert.equal((await post('group_create',{title:'Reverse block',members:['bob','carol']})).status,403);
  assert.equal((await db.query("SELECT count(*)::int n FROM chat_conversations WHERE kind='group'")).rows[0].n,2);

  await db.query("UPDATE chat_members SET status='active' WHERE conversation_id=$1",[group]);
  await db.query("INSERT INTO user_profile VALUES ('alice','Alice',NULL)");
  calls.length=0;
  assert.equal((await post('send',{id:group,body:'Hello again'})).status,201);
  for (let i=0; i<30 && notices.length<2; i++) await new Promise(r=>setTimeout(r,5));
  assert.deepEqual(notices.sort(),['bob','carol']);
  assert.equal(calls.filter(sql=>sql.includes('FROM user_profile')).length,1);

  const [unlinked,linked,unaccepted] = [randomUUID(),randomUUID(),randomUUID()];
  await db.query("INSERT INTO chat_conversations(id,kind,created_by) VALUES($1,'direct','alice'),($2,'direct','alice'),($3,'direct','bob')",[unlinked,linked,unaccepted]);
  await db.query(`INSERT INTO chat_members(conversation_id,user_id,status) VALUES
    ($1,'alice','active'),($1,'frank','active'),($2,'alice','active'),($2,'bob','active'),
    ($3,'alice','request'),($3,'bob','active')`,[unlinked,linked,unaccepted]);
  await db.query(`INSERT INTO chat_messages(conversation_id,sender_id,kind,body) VALUES
    ($1,'frank','text','Unlinked'),($2,'bob','text','Linked'),($3,'bob','text','Not accepted'),
    ($4,'bob','text','Group visible'),($4,'alice','text','Own'),($4,NULL,'system','System')`,[unlinked,linked,unaccepted,group]);
  const cleared = (await db.query("INSERT INTO chat_messages(conversation_id,sender_id,kind,body) VALUES($1,'bob','text','Cleared') RETURNING id",[one.result.id])).rows[0].id;
  await db.query("UPDATE chat_members SET cleared_through_id=$2 WHERE conversation_id=$1 AND user_id='alice'",[one.result.id,cleared]);
  await db.query("INSERT INTO chat_messages(conversation_id,sender_id,kind,deleted_at) VALUES($1,'bob','text',now())",[group]);
  const personal = (await db.query("INSERT INTO chat_messages(conversation_id,sender_id,kind,body) VALUES($1,'bob','text','Hidden') RETURNING id",[group])).rows[0].id;
  await db.query("INSERT INTO chat_hidden_messages(message_id,user_id) VALUES($1,'alice')",[personal]);
  calls.length=0;
  assert.deepEqual(await get('?unread=1'),{status:200,result:{unread:2}});
  assert.equal(calls.length,1);
  assert.doesNotMatch(calls[0], /(?:\bDELETE\b|profile_picture|preview)/i);
  assert.equal((await db.query('SELECT 1 FROM chat_conversations WHERE id=$1',[unlinked])).rows.length,1);
  assert.equal((await get('')).result.unread,2);
  assert.equal((await db.query('SELECT 1 FROM chat_conversations WHERE id=$1',[unlinked])).rows.length,0);

  // An RSVP, not ordinary friendship, connects a guest to this host.
  const { rows: [event] } = await db.query(`INSERT INTO events(slug,host_user_id,title,format,starts_at,ends_at,tz)
    VALUES ('event-contact','frank','Office hours','online',now(),now()+interval '1 hour','UTC') RETURNING id`);
  const start = () => post('start_event_host', { slug:'event-contact' });
  assert.equal((await start()).status,403);
  await db.query("INSERT INTO event_registrations(event_id,user_id,status) VALUES($1,'alice','pending')",[event.id]);
  assert.equal((await post('start',{uid:'frank'})).status,403);
  const hostChat = await start();
  assert.equal(hostChat.status,201);
  assert.deepEqual(await start(),{status:200,result:hostChat.result});
  await db.query("UPDATE chat_members SET status='active' WHERE conversation_id=$1 AND user_id='frank'",[hostChat.result.id]);
  assert.equal((await post('send',{id:hostChat.result.id,body:'Question about the event'})).status,201);
  await db.query("UPDATE event_registrations SET status='declined' WHERE event_id=$1 AND user_id='alice'",[event.id]);
  assert.equal((await start()).status,403);
  assert.equal((await post('send',{id:hostChat.result.id,body:'Another question'})).status,403);
});

test('billing preserves the quota counts and adds usable indexes on previously unindexed date ranges', { skip }, async t => {
  const db = await database(t);
  await db.exec(`
    CREATE TABLE billing_replay_usage (user_id text, used_at timestamptz);
    CREATE TABLE mistakes (user_id text, trade_id bigint, kind text, created_at timestamptz,PRIMARY KEY (user_id,trade_id,kind));
    CREATE TABLE coach_requests (user_id text, created_at timestamptz);
    CREATE TABLE ai_tool_runs (user_id text, tool text, created_at timestamptz);
    CREATE TABLE mt_imported (user_id text, imported_at timestamptz);
    CREATE TABLE coach_daily_tokens (user_id text, day date, spent int);
  `);
  const now = new Date();
  const month = monthStart(now), coach = threeDayStart(now);
  await db.query("INSERT INTO billing_replay_usage VALUES('alice',$1::timestamptz),('alice',$1::timestamptz-interval '1 second'),('bob',$1::timestamptz)",[month]);
  await db.query("INSERT INTO mistakes VALUES('alice',1,'risky',$1::timestamptz),('alice',2,'risky',$1::timestamptz-interval '1 second'),('bob',1,'risky',$1::timestamptz)",[month]);
  await db.query("INSERT INTO coach_requests VALUES('alice',$1::timestamptz),('alice',$1::timestamptz-interval '1 second'),('bob',$1::timestamptz)",[coach]);
  await db.query("INSERT INTO ai_tool_runs VALUES('alice','replay_review',$1),('bob','mistake_insight',$1)",[month]);
  await db.query("INSERT INTO mt_imported VALUES('alice',$1),('bob',$1)",[month]);
  const expected = Object.fromEntries(await Promise.all(Object.entries(usedSql).map(async ([key,sql]) =>
    [key,(await db.query(sql,['alice',featureWindowStart(key,now)])).rows[0].n])));
  const calls = [];
  const tools = await toolUsage({query:(...args)=>{calls.push(args);return db.query(...args);}},'alice','free');
  assert.equal(calls.length,2);
  assert.deepEqual(Object.fromEntries(tools.filter(t=>Object.hasOwn(expected,t.key)).map(t=>[t.key,t.used])),expected);
  assert.equal(tools.find(t=>t.key==='mt_import').used,1);
  assert.equal(tools.find(t=>t.key==='coach').window,'3 days');

  await db.exec(`
    INSERT INTO billing_replay_usage SELECT 'account'||(n%10000), now() FROM generate_series(1,50000) n;
    INSERT INTO mistakes SELECT 'account'||(n%10000),n,'risky',now() FROM generate_series(1,50000) n;
    ANALYZE billing_replay_usage; ANALYZE mistakes;
  `);
  const look = async sql => (await db.query('EXPLAIN '+sql,['alice',month])).rows.map(r=>r['QUERY PLAN']).join('\n');
  assert.match(await look(usedSql.replay),/Seq Scan/);
  const migrationSql = await migration('093_billing_usage_indexes');
  await db.exec(migrationSql);
  await db.exec(migrationSql);
  for (const [key,index] of [['replay','billing_replay_usage_by_user_time'],['mistake','mistakes_by_user_time']]) {
    assert.ok((await look(usedSql[key])).includes(index),key+' range should use '+index);
  }
});
