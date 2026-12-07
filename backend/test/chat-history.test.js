import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import test from 'node:test';
import pg from 'pg';
import { createChat } from '../src/chat.js';

const base = await readFile(new URL('../../database/migrations/058_chat.sql', import.meta.url), 'utf8');
const replies = await readFile(new URL('../../database/migrations/067_chat_message_replies.sql', import.meta.url), 'utf8');

test('chat history and replies are scoped to the conversation and safe before migration', {
  skip: process.env.RUN_LOCAL_ENCRYPTION_DB_TEST !== '1',
}, async () => {
  // Isolated schema on the dedicated loopback CI service. Never use a production DB URL.
  const db = new pg.Client({ connectionString: 'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test' });
  const schema = 'chat_test_' + randomUUID().replaceAll('-', '');
  await db.connect();
  try {
    await db.query('CREATE SCHEMA ' + schema);
    await db.query('SET search_path TO ' + schema);
    await db.query(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea);
      INSERT INTO ledgerline_accounts VALUES ('owner'),('member'),('pending'),('outsider');
      INSERT INTO user_profile(user_id,display_name) VALUES ('owner','Owner'),('member','Member');`);
    await db.query(base);
    for(const name of ['025_admin_audit_log','027_support_tickets','028_notifications','066_grievance_topic','091_chat_moderation','092_personal_chat_clear']) await db.query(await readFile(new URL('../../database/migrations/'+name+'.sql',import.meta.url),'utf8'));
    const room = randomUUID(), other = randomUUID();
    await db.query("INSERT INTO chat_conversations(id,kind,title,created_by) VALUES ($1,'group','Trade club','owner'),($2,'group','Other club','owner')",[room,other]);
    await db.query("INSERT INTO chat_members(conversation_id,user_id,status) VALUES ($1,'owner','active'),($1,'member','active'),($1,'pending','request'),($2,'owner','active')",[room,other]);
    await db.query("INSERT INTO chat_messages(conversation_id,sender_id,kind,body) SELECT $1,'member','text','Line '||n FROM generate_series(1,75) n",[room]);
    const secret = (await db.query("INSERT INTO chat_messages(conversation_id,sender_id,kind,body) VALUES ($1,'owner','text','Other private message') RETURNING id::text",[other])).rows[0].id;
    const original = (await db.query("INSERT INTO chat_messages(conversation_id,sender_id,kind,body) VALUES ($1,'member','text','Review %_ checklist') RETURNING id::text",[room])).rows[0].id;
    const pool = { query: (...args) => db.query(...args), connect: async () => ({ query: (...args) => db.query(...args), release() {} }) };
    let time=0;
    const { handler } = createChat(pool, { authenticate: async req=>({ uid:req.uid }), now:()=>time });
    const call = async (uid, suffix='', body) => {
      const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
      Object.assign(req,{uid,url:'/api/chat?id='+room+suffix,method:body?'POST':'GET',headers:{'content-type':'application/json'}});
      let status,result;
      await handler(req,{ writeHead(code){status=code;},end(data){result=JSON.parse(data);} });
      return { status, result };
    };
    const post = (uid, action, values) => call(uid,'',{id:room,action,...values});

    const latest = await call('owner');
    assert.equal(latest.result.repliesEnabled,false);
    assert.equal(latest.result.messages.length,60);
    assert.equal(latest.result.hasOlder,true);
    assert.equal((await post('owner','send',{body:'A normal message'})).status,201);
    assert.equal((await post('owner','send',{body:'A reply',replyTo:original})).status,409);
    const oldest = await call('owner','&before='+latest.result.messages[0].id);
    assert.equal(oldest.result.messages.length,16);
    assert.equal(oldest.result.hasOlder,false);
    assert.equal((await call('owner','&around='+secret)).status,404);
    assert.equal((await call('outsider','&search=checklist')).status,404);
    assert.equal((await call('pending','&before=25')).status,403);
    assert.equal((await call('pending','&search=checklist')).status,403);
    assert.equal((await call('owner','&search=private')).result.results.length,0);
    assert.deepEqual((await call('owner','&search='+encodeURIComponent('%_ CHECKLIST'))).result.results.map(m=>m.id),[original]);
    const around = await call('owner','&around='+original);
    assert.ok(around.result.messages.some(m=>m.id===original));
    assert.ok(!around.result.messages.some(m=>m.id===secret));

    await db.query(replies);
    time=65_000;
    assert.equal((await call('owner')).result.repliesEnabled,true);
    assert.equal((await post('owner','send',{body:'Cross-conversation reply',replyTo:secret})).status,404);
    const sent=await post('owner','send',{body:'Helpful reminder',replyTo:original});
    assert.equal(sent.status,201);
    const quote=(await call('owner')).result.messages.find(m=>m.id===sent.result.id).reply;
    assert.deepEqual(quote,{id:original,sender:'Member',deleted:false,kind:'text',body:'Review %_ checklist'});
    assert.equal((await post('member','delete_message',{message:original})).status,200);
    assert.deepEqual((await call('owner')).result.messages.find(m=>m.id===sent.result.id).reply,
      {id:original,sender:null,deleted:true,kind:null,body:null});
    assert.equal((await call('owner','&search=checklist')).result.results.length,0);
    assert.equal((await call('owner','&around='+original)).status,404);
  } finally {
    await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').finally(()=>db.end());
  }
});
