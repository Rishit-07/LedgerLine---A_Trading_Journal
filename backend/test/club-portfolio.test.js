import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { groupStore } from '../src/community.js';
import { groupHandler } from '../src/group-api.js';

const engine=process.env.CLUB_GOVERNANCE_PGLITE;
const clubId=randomUUID();
const person={name:'Public Name',avatar:null,portfolioSlug:randomUUID(),host:true};

test('Club Discover member preview requires authentication, validates the club ID, and uses no-store',async()=>{
  let calls=0;
  const handle=groupHandler({query:async(sql,values)=>{
    assert.match(sql,/c\.visibility='public'/);
    assert.match(sql,/w\.visibility='public'/);
    assert.match(sql,/LIMIT 5/);
    assert.deepEqual(values,[clubId]);calls++;return {rows:[person]};
  }},async(req,res)=>{
    if(req.uid)return {uid:req.uid};
    res.writeHead(401,{});res.end('{}');return null;
  },'club');
  const go=async (uid,id)=>{
    let status,headers,result;
    await handle({uid,method:'GET',url:'/api/clubs?memberPreview='+id},{
      writeHead(code,fields){status=code;headers=fields;},end(json){result=JSON.parse(json);},
    });
    return {status,headers,result};
  };
  assert.equal((await go(null,clubId)).status,401);
  assert.equal((await go('visitor','not-a-club')).status,400);
  const good=await go('visitor',clubId);
  assert.equal(calls,1);
  assert.equal(good.status,200);
  assert.equal(good.headers['Cache-Control'],'no-store');
  assert.deepEqual(good.result,{members:[person]});
});

test('Public portfolio links respect member scope, visibility, the sample cap and photo sharing', {skip:!engine},async()=>{
  const {PGlite}=await import(pathToFileURL(engine).href);
  const db=new PGlite();
  const privateClub=randomUUID(),unknownClub=randomUUID();
  const query=async(sql,values)=>(await db.query(sql,values)).rows;
  const store=groupStore(query,'club');
  try{
    const base=(await readFile(new URL('../../database/migrations/015_split_community.sql',import.meta.url),'utf8')).split('\n');
    const ddl=base.slice(base.findIndex(line=>line.startsWith('CREATE TABLE clubs(')),base.findIndex(line=>line.startsWith('INSERT INTO clubs('))).join('\n');
    await db.exec(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile(user_id text PRIMARY KEY,display_name text,profile_picture bytea,onboarded_at timestamptz);
      CREATE TABLE portfolios(user_id text PRIMARY KEY,slug uuid,visibility text,display_name text,sections jsonb);
      CREATE TABLE trade_checks(user_id text,kept boolean);
      ${ddl}`);
    const actors=['owner','link','private','no-photo','hidden-photo','public-4','public-5','public-6','visitor'];
    const slug={};
    for(const id of actors){
      slug[id]=randomUUID();
      const visibility=id==='link'?'link':id==='private'?'private':'public';
      const sections=id==='hidden-photo'?{photo:true,presentation:{hidden:['hello']}}:{photo:id!=='no-photo'};
      await query('INSERT INTO ledgerline_accounts VALUES($1)',[id]);
      await query("INSERT INTO user_profile VALUES ($1,$1,decode('616263','hex'),now())",[id]);
      if(id!=='visitor')await query('INSERT INTO portfolios VALUES ($1,$2,$3,$4,$5)',[id,slug[id],visibility,id==='owner'?'Public Name':'',JSON.stringify(sections)]);
    }
    await query("INSERT INTO clubs(id,owner_id,name,location,description,visibility) VALUES ($1,'owner','public room','','public room','public'),($2,'owner','private room','','private room','private')",[clubId,privateClub]);
    for(const [index,id] of actors.slice(0,-1).entries())await query("INSERT INTO club_members(user_id,club_id,joined_at) VALUES ($1,$2,'2026-12-01'::timestamptz+($3::int*interval '1 day'))",[id,clubId,index]);
    await query("INSERT INTO club_members(user_id,club_id) VALUES ('owner',$1)",[privateClub]);
    const [{id:topic}]=await query("INSERT INTO club_posts(club_id,author_id,kind,body) VALUES ($1,'owner','discussion','Members-only post') RETURNING id::text",[clubId]);
    await query("INSERT INTO club_replies(topic_id,user_id,body) VALUES ($1,'no-photo','Reply published'),($1,'link','Reply unlisted')",[topic]);
    const preview=(await store.memberPreview(clubId)).members;
    assert.equal(preview.length,5);
    assert.deepEqual(preview[0],{name:'Public Name',avatar:'YWJj',portfolioSlug:slug.owner,host:true});
    assert.equal(preview.find(row=>row.name==='no-photo').avatar,null);
    assert.equal(preview.find(row=>row.name==='hidden-photo').avatar,null);
    assert.ok(!preview.some(row=>['link','private'].includes(row.name)));
    assert.deepEqual((await store.memberPreview(privateClub)).members,[]);
    assert.deepEqual((await store.memberPreview(unknownClub)).members,[]);
    const authorized=await store.groups('owner');
    const found=authorized.topics.find(row=>row.id===topic);
    assert.equal(found.portfolioSlug,slug.owner);
    assert.equal(found.replies.find(row=>row.author==='no-photo').portfolioSlug,slug['no-photo']);
    assert.equal(found.replies.find(row=>row.author==='link').portfolioSlug,null);
    assert.equal(authorized.members.find(row=>row.uid==='no-photo').avatar,'YWJj');
    assert.equal(authorized.members.find(row=>row.uid==='private').portfolioSlug,null);
    const outsider=await store.groups('visitor');
    assert.deepEqual(outsider.members,[]);
    assert.deepEqual(outsider.topics,[]);
  }finally{await db.close();}
});
