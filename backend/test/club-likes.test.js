import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';
import { groupStore } from '../src/community.js';

test('club likes are optional, idempotent and limited to member discussions', {
  skip: process.env.RUN_LOCAL_ENCRYPTION_DB_TEST !== '1',
}, async () => {
  const db=new pg.Client({connectionString:'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test'});
  const schema='club_test_'+randomUUID().replaceAll('-','');
  const read=name=>readFile(new URL('../../database/migrations/'+name,import.meta.url),'utf8');
  const base=(await read('015_split_community.sql')).split('\n');
  const clubSchema=base.slice(base.findIndex(line=>line.startsWith('CREATE TABLE clubs(')),base.findIndex(line=>line.startsWith('INSERT INTO clubs('))).join('\n');
  await db.connect();
  try {
    await db.query('CREATE SCHEMA '+schema);
    await db.query('SET search_path TO '+schema);
    await db.query(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea);
      CREATE TABLE portfolios(user_id text PRIMARY KEY,slug uuid,visibility text,sections jsonb);
      CREATE TABLE trade_checks(user_id text,kept boolean);
      INSERT INTO ledgerline_accounts VALUES ('owner'),('member'),('outsider');
      INSERT INTO user_profile(user_id,display_name) VALUES ('owner','Owner'),('member','Member'),('outsider','Outsider');`);
    await db.query(clubSchema);
    const store=groupStore(async(...args)=>(await db.query(...args)).rows,'club');
    const create=(name)=>store.change('owner',{action:'create',name,description:'Trading process',location:'',visibility:'private'});
    const id=(await create('Alpha')).groups[0].id;
    const other=(await create('Beta')).groups[0].id;
    await db.query('INSERT INTO club_members(user_id,club_id) VALUES ($1,$2)',['member',id]);
    const post=(kind,club)=>store.change('owner',{id:club,action:kind,body:'Review checklist'});
    const topicId=(await post('discussion',id)).topics[0].id;
    const goal=(await post('goal',id)).topics[0].id;
    const foreign=(await post('discussion',other)).topics[0].id;
    const react=(uid,topic,liked)=>store.change(uid,{action:'reaction',id,topicId:topic,liked});
    assert.equal((await store.groups('owner')).likesEnabled,false);
    await assert.rejects(react('owner',topicId,true),{status:409});
    await db.query(await read('068_club_post_likes.sql'));
    await assert.rejects(react('outsider',topicId,true),{status:403});
    await assert.rejects(react('member',goal,true),{status:403});
    await assert.rejects(react('member',foreign,true),{status:403});
    assert.equal((await store.groups('outsider')).topics.length,0);
    await react('owner',topicId,true);
    await react('owner',topicId,true);
    const topic=result=>result.topics.find(t=>t.id===topicId);
    assert.equal(topic(await store.groups('member')).likes,1);
    assert.equal(topic(await store.groups('member')).liked,false);
    await react('member',topicId,true);
    const both=topic(await store.groups('member'));
    assert.equal(both.likes,2);
    assert.equal(both.liked,true);
    await react('owner',topicId,false);
    await react('owner',topicId,false);
    assert.equal(topic(await store.groups('owner')).likes,1);
    assert.equal(topic(await store.groups('owner')).liked,false);
    await store.change('member',{id,action:'leave'});
    assert.equal(topic(await store.groups('owner')).likes,0);
  } finally {
    await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').finally(()=>db.end());
  }
});
