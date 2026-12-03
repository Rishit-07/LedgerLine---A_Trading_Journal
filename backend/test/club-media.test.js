import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import test from 'node:test';
import pg from 'pg';
import sharp from 'sharp';
import { prepareClubUploads } from '../src/club-uploads.js';
import { groupHandler } from '../src/group-api.js';

const png=await sharp({create:{width:32,height:16,channels:3,background:'#4f5bd5'}}).png().toBuffer();
function box(type, payload) {
  const header=Buffer.alloc(8);
  header.writeUInt32BE(8+payload.length);header.write(type,4,'ascii');
  return Buffer.concat([header,Buffer.from(payload)]);
}
const mp4=Buffer.concat([box('ftyp','isom0010'),box('moov','metainfo'),box('mdat','payload')]);
const webm=Buffer.from('1a45dfa3874282847765626d18538067ffa30000','hex');

test('club uploads re-encode pictures, permit only supported videos, and reject alternate payloads',async()=>{
  assert.equal((await prepareClubUploads({action:'discussion',format:'video',media:mp4.toString('base64')})).media.type,'video/mp4');
  // A complete EBML header declaring the webm DocType and a Segment tag.
  assert.equal((await prepareClubUploads({action:'discussion',format:'video',media:Buffer.concat([webm,Buffer.alloc(8)]).toString('base64')})).media.type,'video/webm');
  const cover=await prepareClubUploads({action:'create',banner:png.toString('base64')});
  const meta=await sharp(cover.banner.bytes).metadata();
  assert.deepEqual([meta.format,meta.width,meta.height],['jpeg',1200,420]);
  const photo=await prepareClubUploads({action:'discussion',format:'photo',media:png.toString('base64')});
  assert.equal(photo.media.type,'image/jpeg');
  await assert.rejects(prepareClubUploads({action:'banner',banner:Buffer.from('<svg></svg>').toString('base64')}),{status:400});
  await assert.rejects(prepareClubUploads({action:'discussion',format:'video',media:mp4.subarray(0,20).toString('base64')}),{status:400});
  await assert.rejects(prepareClubUploads({action:'discussion',format:'video',media:Buffer.alloc(3*1024*1024+100).toString('base64')}),{status:413});
});

test('club media routes preserve text compatibility, privacy and host-only banners', {
  skip:process.env.RUN_LOCAL_ENCRYPTION_DB_TEST!=='1',
},async()=>{
  const db=new pg.Client({connectionString:'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test'});
  const schema='media_test_'+randomUUID().replaceAll('-','');
  const read=name=>readFile(new URL('../../database/migrations/'+name,import.meta.url),'utf8');
  const base=(await read('015_split_community.sql')).split('\n');
  const ddl=base.slice(base.findIndex(line=>line.startsWith('CREATE TABLE clubs(')),base.findIndex(line=>line.startsWith('INSERT INTO clubs('))).join('\n');
  await db.connect();
  try {
    await db.query('CREATE SCHEMA '+schema);
    await db.query('SET search_path TO '+schema);
    await db.query(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea);
      CREATE TABLE portfolios(user_id text PRIMARY KEY,slug uuid,visibility text,sections jsonb);
      CREATE TABLE trade_checks(user_id text,kept boolean);
      INSERT INTO ledgerline_accounts VALUES ('owner'),('member'),('visitor');
      INSERT INTO user_profile(user_id,display_name) VALUES ('owner','Owner'),('member','Member'),('visitor','Visitor');`);
    const avatar=await sharp(png).jpeg().toBuffer();
    await db.query('UPDATE user_profile SET profile_picture=$1 WHERE user_id=$2',[avatar,'owner']);
    await db.query(ddl);
    const conn={query:(...args)=>db.query(...args),release(){}};
    const handle=groupHandler({connect:async()=>conn},async request=>request.uid?{uid:request.uid}:null,'club');
    const call=async(uid,url='',body)=>{
      const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
      Object.assign(req,{uid,url:'/api/clubs'+url,method:body?'POST':'GET',headers:{'content-type':'application/json'}});
      let status,result,headers;
      await handle(req,{writeHead(code,values){status=code;headers=values;},end(value){result=JSON.parse(value);}});
      return {status,result,headers};
    };
    const uploaded=png.toString('base64');
    const club={action:'create',name:'Trade room',description:'Review',location:'',visibility:'private',joinMode:'invite'};
    assert.equal((await call('owner','',{...club,banner:uploaded})).status,409);
    const plain=await call('owner','',club);
    assert.equal(plain.status,200);assert.equal(plain.result.mediaEnabled,false);
    assert.equal(Buffer.from(plain.result.viewer.avatar,'base64').compare(avatar),0);
    const id=plain.result.groups[0].id;
    assert.equal((await call('owner','',{action:'discussion',id,body:'Legacy plain post'})).status,200);
    await db.query(await read('069_club_feed_media.sql'));
    const withCover=await call('owner','',{...club,name:'Public desk',visibility:'public',banner:uploaded});
    assert.equal(withCover.status,200);
    const publicId=withCover.result.groups.find(x=>x.name==='Public desk').id;
    assert.equal((await call('visitor','?banner='+publicId)).status,200);
    const membersOnly=await call('owner','',{action:'banner',id,banner:uploaded});
    assert.equal(membersOnly.result.groups.find(x=>x.id===id).banner,true);
    assert.equal((await call('visitor','?banner='+id)).status,404);
    await db.query('INSERT INTO club_members(user_id,club_id) VALUES ($1,$2)',['member',id]);
    assert.equal((await call('member','',{action:'banner',id,banner:null})).status,403);
    const banner=await call('member','?banner='+id);
    assert.equal(banner.status,200);assert.equal(banner.headers['Cache-Control'],'no-store');assert.equal(banner.result.type,'image/jpeg');
    const article=await call('member','',{action:'discussion',id,format:'article',title:'Weekly reflections',body:'A'.repeat(1400)});
    assert.equal(article.status,200);assert.equal(article.result.topics[0].title,'Weekly reflections');
    const video=await call('member','',{action:'discussion',id,format:'video',body:'',media:mp4.toString('base64')});
    assert.equal(video.status,200);
    const topic=video.result.topics.find(x=>x.format==='video');
    assert.equal(topic.mediaType,'video/mp4');assert.equal(topic.media_data,undefined);assert.equal(topic.data,undefined);
    assert.equal((await call('visitor','?id='+id+'&media='+topic.id)).status,404);
    assert.equal((await call('owner','?id='+publicId+'&media='+topic.id)).status,404);
    const response=await call('owner','?id='+id+'&media='+topic.id);
    assert.equal(response.status,200);assert.deepEqual(Buffer.from(response.result.data,'base64'),mp4);
    assert.equal((await call('owner','',{action:'banner',id,banner:null})).status,200);
    assert.equal((await call('member','?banner='+id)).status,404);
    assert.equal((await call('owner','?id='+id)).result.governanceEnabled,false);
    await db.query(await read('070_club_governance.sql'));
    const role=await call('owner','',{id,action:'role_save',name:'Moderator',priority:60,permissions:['requests','remove','ban']});
    const moderator=role.result.governance[id].roles[0];
    const assign=await call('owner','',{id,action:'role_assign',member:'member',roleId:moderator.id});
    assert.equal(assign.result.members.find(x=>x.uid==='member'&&x.groupId===id).roleName,'Moderator');
    assert.equal(assign.result.members.find(x=>x.groupId===id).roleName,'Owner');
    const legacy=assign.result.topics.find(x=>x.body==='Legacy plain post');
    assert.equal((await call('member','',{id,action:'post_remove',topicId:legacy.id})).status,403);
    assert.equal((await call('member','',{id,action:'post_remove',topicId:topic.id})).status,200);
    assert.equal((await call('owner','?id='+id+'&media='+topic.id)).status,404);
    await db.query("UPDATE clubs SET join_mode='request' WHERE id=$1",[id]);
    assert.equal((await call('visitor','',{id,action:'join'})).status,200);
    const requests=await call('member','?id='+id);
    assert.ok(requests.result.requests.some(x=>x.member==='visitor'&&x.groupId===id));
    assert.equal((await call('member','',{id,action:'approve',member:'visitor'})).status,200);
    assert.equal((await call('member','',{id,action:'member_ban',member:'visitor'})).status,200);
    const code=assign.result.groups.find(x=>x.id===id).code;
    assert.equal((await call('visitor','',{action:'join',code})).status,403);
    const afterBan=await call('owner','?id='+id);
    assert.equal(afterBan.result.groups.find(x=>x.id===id).members,2);
    assert.equal(afterBan.result.governance[id].bans[0].uid,'visitor');
    assert.equal((await call('member','',{id,action:'member_unban',member:'visitor'})).status,200);
    assert.equal((await call('owner','?id='+id)).result.groups.find(x=>x.id===id).members,2);
  }finally{
    await db.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE').finally(()=>db.end());
  }
});
