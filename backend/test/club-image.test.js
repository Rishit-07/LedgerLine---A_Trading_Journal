import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import sharp from 'sharp';
import { prepareClubUploads } from '../src/club-uploads.js';
import { groupHandler } from '../src/group-api.js';

const png=(await sharp({create:{width:300,height:120,channels:3,background:'#4f5bd5'}}).png().toBuffer()).toString('base64');
const metadata=async file=>{const m=await sharp(file.bytes).metadata();return [m.format,m.width,m.height];};
test('Club creation accepts both the square image and the separate wide banner',async()=>{
  const result=await prepareClubUploads({action:'create',clubImage:png,banner:png});
  assert.deepEqual(await metadata(result.clubImage),['jpeg',320,320]);
  assert.deepEqual(await metadata(result.banner),['jpeg',1200,420]);
  await assert.rejects(prepareClubUploads({action:'club_image',clubImage:Buffer.alloc(524291).toString('base64')}),{status:413});
  await assert.rejects(prepareClubUploads({action:'club_image',clubImage:Buffer.from('<svg/>').toString('base64')}),{status:400});
});

const pglite=process.env.CLUB_GOVERNANCE_PGLITE;
test('Club image upload, authorization, discoverability and removal in PostgreSQL',{skip:!pglite},async ()=>{
  const {PGlite}=await import(pathToFileURL(pglite).href);
  const db=new PGlite();
  const read=name=>readFile(new URL('../../database/migrations/'+name,import.meta.url),'utf8');
  const base=(await read('015_split_community.sql')).split('\n');
  const ddl=base.slice(base.findIndex(line=>line.startsWith('CREATE TABLE clubs(')),base.findIndex(line=>line.startsWith('INSERT INTO clubs('))).join('\n');
  await db.exec(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
    CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea,onboarded_at timestamptz);
    CREATE TABLE portfolios(user_id text PRIMARY KEY,slug uuid,visibility text,sections jsonb);
    CREATE TABLE trade_checks(user_id text,kept boolean);
    INSERT INTO ledgerline_accounts VALUES ('owner'),('member'),('visitor');
    INSERT INTO user_profile(user_id,display_name) VALUES ('owner','Owner'),('member','Member'),('visitor','Visitor');
    ${ddl}`);
  const conn={query:(...args)=>db.query(...args),release(){}};
  const handle=groupHandler({connect:async()=>conn},async (request,response)=>{
    if(request.uid)return {uid:request.uid};
    response.writeHead(401,{});response.end('{}');
  },'club');
  const call=async(uid,url='',body)=>{
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
    Object.assign(req,{uid,url:'/api/clubs'+url,method:body?'POST':'GET',headers:{'content-type':'application/json'}});
    let status,result;
    await handle(req,{writeHead(code){status=code;},end(value){result=JSON.parse(value);}});
    return {status,result};
  };
  try{
    const create={action:'create',name:'Trading circle',description:'Review',location:'',visibility:'private',clubImage:png,banner:png};
    await db.exec(await read('069_club_feed_media.sql'));
    assert.equal((await call('owner','',create)).status,409);
    await db.exec(await read('075_club_images.sql'));
    const privateClub=await call('owner','',create);
    assert.equal(privateClub.status,200);
    const id=privateClub.result.groups[0].id;
    assert.equal(privateClub.result.groups[0].hasClubImage,true);
    const publicClub=await call('owner','',{...create,visibility:'public',name:'Public club'});
    const publicId=publicClub.result.groups.find(g=>g.name==='Public club').id;
    assert.equal((await call('visitor','?clubImage='+publicId)).status,200);
    assert.equal((await call('', '?clubImage='+publicId)).status,401);
    assert.equal((await call('visitor','?clubImage='+id)).status,404);
    assert.equal((await call('visitor','?id='+id)).result.groups.find(g=>g.id===id).hasClubImage,false);
    await db.query('INSERT INTO club_members(user_id,club_id) VALUES ($1,$2)',['member',id]);
    assert.equal((await call('member','?clubImage='+id)).status,200);
    assert.equal((await call('member','',{action:'club_image',id,clubImage:null})).status,403);
    assert.equal((await call('owner','',{action:'club_image',id,clubImage:png})).status,200);
    assert.equal((await call('owner','',{action:'club_image',id,clubImage:null})).status,200);
    assert.equal((await call('member','?clubImage='+id)).status,404);
    assert.equal((await call('member','?banner='+id)).status,200);
  }finally{await db.close();}
});
