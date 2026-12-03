import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { groupHandler } from '../src/group-api.js';
import { clubMyPosts } from '../src/club-my-posts.js';

const engine=process.env.CLUB_GOVERNANCE_PGLITE;
test('My posts uses the signed-in author, validates filters, and prevents caching', async()=>{
  const seen=[];
  const auth=async(req,res)=>{
    if(req.uid)return {uid:req.uid};
    res.writeHead(401,{});res.end('{}');return null;
  };
  const handle=groupHandler({query:async(sql,values)=>{
    seen.push({sql,values});
    return {rows:sql.includes('to_regclass')?[{general:true,details:true}]:[]};
  }},auth,'club');
  const fetch=async(uid,url)=>{
    let data,status,headers;
    await handle({uid,url,method:'GET'},{writeHead(code,fields){status=code;headers=fields;},end(json){data=JSON.parse(json);}});
    return {status,headers,data};
  };
  assert.equal((await fetch(null,'/api/clubs?myPosts=1')).status,401);
  assert.equal((await fetch('me','/api/clubs?myPosts=1&source=hidden')).status,400);
  assert.equal((await fetch('me','/api/clubs?myPosts=1&page=0')).status,400);
  const result=await fetch('me','/api/clubs?myPosts=1&source=general&page=2&uid=other');
  assert.equal(result.status,200);
  assert.equal(result.headers['Cache-Control'],'no-store');
  assert.deepEqual(seen.at(-1).values,['me',21,20]);
  assert.doesNotMatch(seen.at(-1).sql,/FROM club_posts/);
});

test('My posts combines newest own posts, source filters, and private club access', {skip:!engine}, async()=>{
  const {PGlite}=await import(pathToFileURL(engine).href);
  const db=new PGlite();
  const query=async(sql,args)=>(await db.query(sql,args)).rows;
  try{
    await db.exec(`CREATE TABLE clubs(id text PRIMARY KEY,name text,visibility text);
      CREATE TABLE club_members(club_id text,user_id text);
      CREATE TABLE club_posts(id bigint PRIMARY KEY,club_id text,author_id text,kind text,body text,created_at timestamptz);
      INSERT INTO clubs VALUES ('joined','My group','private'),('left','Former club','private'),('open','Public club','public');
      INSERT INTO club_members VALUES ('joined','me');
      INSERT INTO club_posts VALUES (1,'joined','me','discussion','Private own','2026-12-03T01:00Z'),
        (2,'left','me','discussion','Lost access','2026-12-03T01:01Z'),
        (3,'open','me','discussion','Public own','2026-12-03T01:02Z'),
        (4,'joined','other','discussion','Someone else','2026-12-03T01:03Z'),
        (5,'open','me','goal','Unjoined goal','2026-12-03T01:04Z');`);
    const before=await clubMyPosts(query,'me');
    assert.deepEqual(before.items.map(p=>p.excerpt),['Public own','Private own']);
    await db.exec(`CREATE TABLE community_feed_posts(id text PRIMARY KEY,author_uid text,kind text,title text,body text,created_at timestamptz);
      CREATE TABLE club_post_details(post_id bigint PRIMARY KEY,format text,title text);
      INSERT INTO club_post_details VALUES (1,'article','My club article');
      INSERT INTO community_feed_posts VALUES ('mine','me','question','Question',repeat('x',300),'2026-12-03T01:06Z'),
        ('other','other','post',null,'Another user','2026-12-03T01:07Z');`);
    const all=await clubMyPosts(query,'me');
    assert.deepEqual(all.items.map(p=>[p.source,p.id,p.kind]),[['general','mine','question'],['club','3','post'],['club','1','blog']]);
    assert.equal(all.items.at(-1).clubName,'My group');
    assert.equal(all.items.at(-1).visibility,'private');
    assert.equal(all.items.at(-1).title,'My club article');
    assert.equal(all.items[0].excerpt.length,280);
    assert.equal(all.items[0].excerptTruncated,true);
    assert.equal((await clubMyPosts(query,'me',{source:'general',page:1})).items.length,1);
    assert.equal((await clubMyPosts(query,'me',{source:'club',page:1})).items.length,2);
    await db.exec(`INSERT INTO community_feed_posts SELECT 'old-'||n,'me','post',null,'Older post','2026-12-02T00:00Z' FROM generate_series(1,22) n;`);
    const first=await clubMyPosts(query,'me');
    const next=await clubMyPosts(query,'me',{source:'all',page:2});
    assert.equal(first.items.length,20);
    assert.equal(first.hasMore,true);
    assert.equal(next.items.length,5);
    assert.equal(next.hasMore,false);
    assert.ok(next.items.every(item=>!first.items.some(other=>other.id===item.id&&other.source===item.source)));
  }finally{await db.close();}
});
