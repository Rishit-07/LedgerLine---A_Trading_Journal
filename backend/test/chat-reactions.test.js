import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import test from 'node:test';
import pg from 'pg';
import {createChat} from '../src/chat.js';
import { applyChatEventSchema } from './helpers/chat-event-schema.js';

test('emoji reactions replace, aggregate, remove, and respect chat visibility', {
  skip: !process.env.CHAT_REACTIONS_TEST_URL && process.env.RUN_LOCAL_ENCRYPTION_DB_TEST!=='1',
}, async()=>{
  const db=new pg.Client({connectionString:process.env.CHAT_REACTIONS_TEST_URL??'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test'});
  const schema='reaction_test_'+randomUUID().replaceAll('-','');
  await db.connect();
  try{
    await db.query('CREATE SCHEMA '+schema);
    await db.query('SET search_path TO '+schema);
    await db.query(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea);
      INSERT INTO ledgerline_accounts VALUES('alice'),('bob'),('carol'),('invited'),('outsider');`);
    for(const file of ['058_chat','067_chat_message_replies','091_chat_moderation','092_personal_chat_clear','098_chat_message_reactions']){
      if(file==='091_chat_moderation')await db.query('CREATE TABLE support_tickets(id bigint PRIMARY KEY)');
      await db.query(await readFile(new URL('../../database/migrations/'+file+'.sql',import.meta.url),'utf8'));
    }
    await db.query(`CREATE TABLE streak_friends(user_id text,friend_user_id text,status text);
      INSERT INTO streak_friends VALUES('alice','bob','active');
      CREATE TABLE club_members(club_id bigint,user_id text);
      CREATE TABLE space_members(space_id bigint,user_id text);
      CREATE TABLE spaces(id bigint,owner_id text);
      CREATE TABLE space_memberships(space_id bigint,student_id text,status text);`);
    await applyChatEventSchema(db.query.bind(db));
    const pool={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
    const {handler}=createChat(pool,{authenticate:async req=>({uid:req.uid})});
    const room=randomUUID(),other=randomUUID(),pending=randomUUID();
    await db.query(`INSERT INTO chat_conversations(id,kind,created_by) VALUES($1,'group','alice'),($2,'group','alice'),($3,'direct','alice');
    `,[room,other,pending]);
    await db.query(`INSERT INTO chat_members(conversation_id,user_id,status)
      SELECT $1::uuid,u,s FROM (VALUES('alice','active'),('bob','active'),('carol','active'),('invited','request')) m(u,s)
      UNION ALL SELECT $2::uuid,'alice','active' UNION ALL SELECT $3::uuid,'alice','active' UNION ALL SELECT $3::uuid,'bob','request'`,[room,other,pending]);
    const message=async(conv,kind='text')=>(await db.query(`INSERT INTO chat_messages(conversation_id,sender_id,kind,body)
      VALUES($1,'bob',$2,'A message') RETURNING id::text`,[conv,kind])).rows[0].id;
    const id=await message(room),hidden=await message(room),system=await message(room,'system'),secret=await message(other),requested=await message(pending);
    const invoke=async(uid,body,suffix='',chat=room)=>{
      const req=Readable.from(body?[Buffer.from(JSON.stringify({id:chat,...body}))]:[]);
      Object.assign(req,{uid,url:'/api/chat?id='+chat+suffix,method:body?'POST':'GET',headers:{'content-type':'application/json'}});
      let status,result;
      await handler(req,{writeHead(code){status=code;},end(payload){result=JSON.parse(payload);}});
      return {status,result};
    };
    const react=(uid,emoji,msg=id,chat=room)=>invoke(uid,{action:'react',message:msg,emoji},'',chat);
    const from=(response,msg=id)=>response.result.messages.find(m=>m.id===msg);
    assert.equal((await react('outsider','❤️')).status,404);
    assert.equal((await react('invited','❤️')).status,403);
    assert.equal((await react('alice','❤️',secret)).status,404);
    assert.equal((await react('alice','❤️',system)).status,404);
    assert.equal((await react('alice','https://example.com')).status,400);
    assert.equal((await react('bob','🔥',requested,pending)).status,403);
    assert.equal((await react('alice','🔥',requested,pending)).status,403);
    assert.equal((await invoke('alice',null,'',pending)).result.reactionsEnabled,false);
    await db.query("UPDATE chat_members SET status='active' WHERE conversation_id=$1 AND user_id='bob'",[pending]);
    assert.equal((await invoke('alice',null,'',pending)).result.reactionsEnabled,true);
    assert.equal((await react('alice','🔥',requested,pending)).status,200);
    assert.deepEqual(from(await invoke('bob',null,'',pending),requested).reactions,[{emoji:'🔥',count:1,mine:false}]);
    await db.query("INSERT INTO chat_blocks(blocker_id,blocked_id) VALUES('bob','alice')");
    assert.equal((await react('alice','👍',requested,pending)).status,404);
    assert.equal((await invoke('bob',null,'',pending)).result.reactionsEnabled,false);
    assert.equal(from(await invoke('bob',null,'',pending),requested).reactions,undefined);
    await db.query("DELETE FROM chat_blocks WHERE blocker_id='bob' AND blocked_id='alice'");
    await db.query("DELETE FROM chat_conversations WHERE id=$1",[pending]);
    assert.equal((await invoke('alice')).result.reactionsEnabled,true);
    const love={emoji:'❤️',count:1,mine:true};
    assert.deepEqual((await react('alice','❤️')).result.reactions,[love]);
    assert.deepEqual((await react('alice','❤️')).result.reactions,[love]);
    assert.deepEqual(from(await invoke('bob')).reactions,[{...love,mine:false}]);
    assert.deepEqual((await react('carol','❤️')).result.reactions,[{...love,count:2}]);
    assert.deepEqual(from(await invoke('alice',null,'&status='+id)).reactions,[{...love,count:2}]);
    await react('alice','🔥');
    assert.deepEqual(from(await invoke('bob',null,'&around='+id)).reactions,[{...love,mine:false},{emoji:'🔥',count:1,mine:false}]);
    await db.query("INSERT INTO chat_blocks(blocker_id,blocked_id) VALUES('carol','alice')");
    assert.deepEqual(from(await invoke('alice')).reactions,[{emoji:'🔥',count:1,mine:true}]);
    assert.deepEqual((await react('alice',null)).result.reactions,[]);
    assert.deepEqual((await react('alice',null)).result.reactions,[]);
    await invoke('alice',{action:'hide_message',message:hidden});
    assert.equal((await react('alice','👍',hidden)).status,404);
    assert.equal((await react('bob','👍',hidden)).status,200);
    await invoke('alice',{action:'clear_chat'});
    assert.equal((await react('alice','👍',id)).status,404);
    assert.equal((await react('bob','👍',id)).status,200);
    assert.equal((await invoke('bob',{action:'delete_message',message:id})).status,200);
    assert.equal((await react('bob','👍',id)).status,404);
    assert.deepEqual(from(await invoke('bob',null,'&status='+id)),{id,deleted:true});
    assert.equal((await db.query('SELECT 1 FROM chat_message_reactions WHERE message_id=$1',[id])).rowCount,0);
    await db.query('DELETE FROM chat_conversations WHERE id=$1',[room]);
    assert.equal((await db.query('SELECT * FROM chat_message_reactions')).rowCount,0);
  }finally{
    await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
    await db.end();
  }
});
