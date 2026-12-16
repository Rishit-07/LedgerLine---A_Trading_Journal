import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import pg from 'pg';
import {createChat} from '../src/chat.js';
import { applyChatEventSchema } from './helpers/chat-event-schema.js';

test('send and preview only use accepted chats and still-visible messages', {
  skip:!process.env.CHAT_LINKS_TEST_URL&&process.env.RUN_LOCAL_ENCRYPTION_DB_TEST!=='1',
}, async()=>{
  const db=new pg.Client({connectionString:process.env.CHAT_LINKS_TEST_URL??'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test'});
  const schema='link_test_'+randomUUID().replaceAll('-','');
  await db.connect();
  try{
    await db.query('CREATE SCHEMA '+schema);
    await db.query('SET search_path TO '+schema);
    await db.query(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea);
      INSERT INTO ledgerline_accounts VALUES('alice'),('bob'),('outside');
      CREATE TABLE support_tickets(id bigint PRIMARY KEY);
      CREATE TABLE streak_friends(user_id text,friend_user_id text,status text);
      INSERT INTO streak_friends VALUES('alice','bob','active');
      CREATE TABLE club_members(club_id bigint,user_id text);
      CREATE TABLE space_members(space_id bigint,user_id text);
      CREATE TABLE spaces(id bigint,owner_id text);
      CREATE TABLE space_memberships(space_id bigint,student_id text,status text);`);
    for(const file of ['058_chat','067_chat_message_replies','091_chat_moderation','092_personal_chat_clear','098_chat_message_reactions']){
      await db.query(await readFile(new URL('../../database/migrations/'+file+'.sql',import.meta.url),'utf8'));
    }
    await applyChatEventSchema(db.query.bind(db));
    const pool={query:(...args)=>db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
    const loaded=[],previewResult={data:'dGVzdC1pbWFnZQ=='};
    const {handler}=createChat(pool,{authenticate:async req=>({uid:req.uid}),linkPreview:async(href,uid)=>{
      loaded.push([href,uid]);return previewResult;
    }});
    const id=randomUUID();
    await db.query("INSERT INTO chat_conversations(id,kind,created_by) VALUES($1,'direct','alice')",[id]);
    await db.query("INSERT INTO chat_members(conversation_id,user_id,status) VALUES($1,'alice','active'),($1,'bob','request')",[id]);
    const invoke=async(uid,body,suffix='')=>{
      const req=Readable.from(body?[Buffer.from(JSON.stringify({id,...body}))]:[]);
      Object.assign(req,{uid,url:'/api/chat?id='+id+suffix,method:body?'POST':'GET',headers:{'content-type':'application/json'}});
      let status,result;
      await handler(req,{writeHead(code){status=code;},end(payload){result=JSON.parse(payload);}});
      return {status,result};
    };
    const body='Read https://ledgerline.dev/story and https://ledgerline.dev/another.';
    assert.equal((await invoke('alice')).result.requestRemaining,3);
    assert.equal((await invoke('bob')).result.requestRemaining,null);
    assert.equal((await invoke('alice',{action:'send',body})).status,400);
    assert.equal((await invoke('alice')).result.requestRemaining,3);
    const plain=await invoke('alice',{action:'send',body:'Hey there!'});
    assert.equal(plain.status,201);
    assert.equal(plain.result.requestRemaining,2);
    assert.equal((await invoke('alice',null,'&preview='+plain.result.id)).status,403);
    assert.equal((await invoke('bob',null,'&preview='+plain.result.id)).status,403);
    assert.equal((await invoke('alice',{action:'hide_message',message:plain.result.id})).status,200);
    assert.equal((await invoke('alice')).result.requestRemaining,2);
    const second=await invoke('alice',{action:'send',body:'Second message'});
    assert.equal(second.result.requestRemaining,1);
    assert.equal((await invoke('alice',{action:'delete_message',message:second.result.id})).status,200);
    assert.equal((await invoke('alice')).result.requestRemaining,1);
    const third=await invoke('alice',{action:'send',body:'Third message'});
    assert.equal(third.result.requestRemaining,0);
    assert.equal((await invoke('alice')).result.requestRemaining,0);
    assert.equal((await invoke('alice',{action:'send',body:'Fourth message'})).status,403);
    await db.query("UPDATE chat_members SET status='active' WHERE conversation_id=$1 AND user_id='bob'",[id]);
    const posted=await invoke('alice',{action:'send',body});
    assert.equal(posted.status,201);
    assert.equal(posted.result.requestRemaining,null);
    assert.equal((await invoke('alice')).result.requestRemaining,null);
    const target='&preview='+posted.result.id;
    assert.equal((await invoke('outside',null,target)).status,404);
    assert.equal((await invoke('bob')).result.messages.at(-1).body,body);
    assert.deepEqual(loaded,[]);
    assert.deepEqual((await invoke('bob',null,target+'&url=https://unrelated.dev')).result,{image:previewResult});
    assert.deepEqual(loaded,[['https://ledgerline.dev/story','bob']]);
    assert.equal((await invoke('bob',{action:'hide_message',message:posted.result.id})).status,200);
    assert.equal((await invoke('bob',null,target)).status,404);
    assert.deepEqual((await invoke('alice',null,target)).result,{image:previewResult});
    assert.equal((await invoke('alice',{action:'delete_message',message:posted.result.id})).status,200);
    assert.equal((await invoke('alice',null,target)).status,404);
    assert.equal(loaded.length,2);
  }finally{
    await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');
    await db.end();
  }
});
