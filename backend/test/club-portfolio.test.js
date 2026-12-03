import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { groupStore } from '../src/community.js';
import { communityFeedStore } from '../src/community-feed.js';
import { groupHandler } from '../src/group-api.js';
import { prepareClubUploads } from '../src/club-uploads.js';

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

test('Club visitor access, visibility-based joins, profiles and scoped follows respect membership', {skip:!engine},async()=>{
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
    assert.equal(outsider.followEnabled,false);
    assert.ok(!outsider.groups.some(g=>g.id===privateClub));

    // Legacy join_mode values cannot bypass the real visibility policy.
    await query("UPDATE clubs SET join_mode='invite' WHERE id=$1",[clubId]);
    await query("UPDATE clubs SET join_mode='open' WHERE id=$1",[privateClub]);
    const [[{code:privateCode}],[{id:privateTopic}]]=await Promise.all([
      query("SELECT invite_code::text AS code FROM clubs WHERE id=$1",[privateClub]),
      query("INSERT INTO club_posts(club_id,author_id,kind,body) VALUES ($1,'owner','discussion','Private discussion') RETURNING id::text",[privateClub]),
    ]);
    await query("INSERT INTO club_posts(club_id,author_id,kind,body) VALUES ($1,'owner','goal','Member-only challenge')",[clubId]);
    const conn={query:(...args)=>db.query(...args),release(){}};
    const handle=groupHandler({connect:async()=>conn},async()=>({uid:'visitor'}),'club');
    const get=async queryString=>{
      let status,result;
      await handle({method:'GET',url:'/api/clubs?'+queryString},{
        writeHead(code){status=code;},end(raw){result=JSON.parse(raw);},
      });
      return {status,result};
    };
    const {status:publicStatus,result:publicVisitor}=await get('id='+clubId);
    assert.equal(publicStatus,200);
    assert.equal(publicVisitor.groups.find(g=>g.id===clubId).joinMode,'open');
    assert.deepEqual(publicVisitor.members,[]);
    assert.deepEqual(publicVisitor.topics.map(t=>t.id),[topic]);
    assert.equal(publicVisitor.topics[0].authorUid,null);
    assert.equal(publicVisitor.topics[0].replies.find(r=>r.author==='no-photo').avatar,null);
    assert.deepEqual((await get('id='+privateClub)).result.topics,[]);
    await db.exec(await readFile(new URL('../../database/migrations/069_club_feed_media.sql',import.meta.url),'utf8'));
    await query(`INSERT INTO club_post_details(post_id,uploaded_by,format,media_type,media_data)
      VALUES($1,'owner','photo','image/jpeg',decode('616263','hex')),($2,'owner','photo','image/jpeg',decode('616263','hex'))`,[topic,privateTopic]);
    assert.equal((await get('id='+clubId+'&media='+topic)).result.data,'YWJj');
    assert.equal((await get('id='+privateClub+'&media='+privateTopic)).status,404);
    assert.equal((await get('id='+clubId+'&media='+privateTopic)).status,404);
    await assert.rejects(store.change('visitor',{action:'reply',id:clubId,topicId:topic,body:'No access yet'}),{status:403});
    await assert.rejects(store.change('visitor',{action:'discussion',id:privateClub,body:'No access yet'}),{status:403});
    const joined=await store.change('visitor',{action:'join',id:clubId});
    assert.equal(joined.joinedClubId,clubId);
    assert.equal(joined.groups.find(g=>g.id===clubId).joined,true);
    assert.equal(joined.groups.find(g=>g.id===clubId).participated,false);
    const firstReply=await store.change('visitor',{action:'reply',id:clubId,topicId:topic,body:'Joined and can reply'});
    assert.equal(firstReply.groups.find(g=>g.id===clubId).participated,true);
    assert.equal(firstReply.replyDetailsEnabled,false);
    await db.exec(await readFile(new URL('../../database/migrations/073_club_thread_replies.sql',import.meta.url),'utf8'));
    const parent=firstReply.topics.find(t=>t.id===topic).replies.find(r=>r.body==='Joined and can reply');
    const pdf=Buffer.from('%PDF-1.4\n'+' '.repeat(70)+'\n%%EOF\n');
    const document=await prepareClubUploads({action:'reply',mediaKind:'document',media:pdf.toString('base64'),fileName:'../../my notes.pdf'});
    const child={...document,id:clubId,topicId:topic,body:'Nested reply',parentId:parent.id};
    const threaded=await store.change('visitor',child);
    assert.equal(threaded.replyMediaEnabled,true);
    const nested=threaded.topics.find(t=>t.id===topic).replies.find(r=>r.body==='Nested reply');
    assert.equal(nested.parentId,parent.id);
    assert.equal(nested.fileName,'my notes.pdf');
    assert.equal((await store.getUpload('link',{replyMedia:nested.id,id:clubId})).data.replace(/\s+/g,''),pdf.toString('base64'));
    await assert.rejects(store.getUpload('visitor',{replyMedia:nested.id,id:privateClub}),{status:404});
    await assert.rejects(store.change('owner',{...child,id:privateClub,topicId:privateTopic}),{status:404});
    const privateReply=await store.change('owner',{...document,id:privateClub,topicId:privateTopic,body:'Private attachment'});
    const privateId=privateReply.topics.find(t=>t.id===privateTopic).replies[0].id;
    await assert.rejects(store.getUpload('visitor',{replyMedia:privateId,id:privateClub}),{status:404});
    assert.equal((await store.getUpload('owner',{replyMedia:privateId,id:privateClub})).type,'application/pdf');
    assert.equal((await store.getUpload('private',{replyMedia:nested.id,id:clubId})).fileName,'my notes.pdf');
    assert.equal(nested.you,true);
    assert.equal((await store.groups('owner',clubId)).topics.find(t=>t.id===topic).replies.find(r=>r.id===nested.id).you,false);
    const editing={action:'edit_reply',id:clubId,topicId:topic,replyId:nested.id,body:'Edited text'};
    await assert.rejects(store.change('owner',editing),{status:404});
    await assert.rejects(store.change('visitor',{...editing,id:privateClub,topicId:privateTopic}),{status:404});
    await assert.rejects(store.change('visitor',{...editing,body:' '}),{status:400});
    const edited=await store.change('visitor',editing);
    const loaded=edited.topics.find(t=>t.id===topic).replies.find(r=>r.id===nested.id);
    assert.equal(loaded.body,'Edited text');
    assert.equal(loaded.createdAt,nested.createdAt);
    assert.equal(loaded.fileName,'my notes.pdf');
    await query("UPDATE club_replies SET created_at=now()-interval '15 minutes' WHERE id=$1",[nested.id]);
    await assert.rejects(store.change('visitor',editing),{status:409});
    const deleting={action:'delete_reply',id:clubId,topicId:topic,replyId:parent.id};
    await assert.rejects(store.change('owner',deleting),{status:404});
    await store.change('visitor',deleting);
    assert.equal((await store.groups('visitor',clubId)).topics.find(t=>t.id===topic).replies.find(r=>r.id===nested.id).parentId,null);
    await store.change('visitor',{...deleting,replyId:nested.id});
    await assert.rejects(store.getUpload('visitor',{replyMedia:nested.id,id:clubId}),{status:404});
    const requested=await store.change('visitor',{action:'join',code:privateCode});
    assert.equal(requested.requestedClubId,privateClub);
    const selected=requested.groups.find(g=>g.id===privateClub);
    assert.equal(selected.joinMode,'request');
    assert.equal(selected.pending,true);
    assert.equal(selected.joined,false);
    assert.ok(!requested.topics.some(t=>t.id===privateTopic));
    assert.ok(!requested.members.some(m=>m.groupId===privateClub));
    await assert.rejects(store.change('visitor',{action:'approve',id:privateClub,member:'visitor'}),{status:403});
    await store.change('owner',{action:'decline',id:privateClub,member:'visitor'});
    assert.equal((await store.groups('visitor',privateClub)).groups[0].pending,false);
    assert.equal((await store.change('visitor',{action:'join',id:privateClub})).requestedClubId,privateClub);
    await store.change('owner',{action:'approve',id:privateClub,member:'visitor'});
    assert.ok((await store.groups('visitor',privateClub)).topics.some(t=>t.id===privateTopic));
    assert.equal((await store.change('visitor',{action:'join',code:privateCode})).joinedClubId,privateClub);

    await db.exec(await readFile(new URL('../../database/migrations/071_general_community_feed.sql',import.meta.url),'utf8'));
    const feed=communityFeedStore(query);
    const follow={action:'follow',authorUid:'owner',enabled:true};
    await assert.rejects(feed.change('visitor',follow),{status:404});
    await assert.rejects(feed.change('visitor',{...follow,clubId:'invalid'}),{status:400});
    await assert.rejects(feed.change('link',{...follow,clubId:privateClub}),{status:403});
    await assert.rejects(feed.change('visitor',{...follow,authorUid:'link',clubId:privateClub}),{status:403});
    await feed.change('visitor',{...follow,clubId:privateClub});
    const followed=await store.groups('visitor',privateClub);
    assert.equal(followed.followEnabled,true);
    assert.equal(followed.topics.find(t=>t.id===privateTopic).following,true);
    assert.equal(followed.members.find(m=>m.groupId===privateClub&&m.uid==='owner').following,true);
    assert.equal(followed.topics.find(t=>t.id===topic).replies.find(r=>r.author==='link').authorUid,'link');
    await feed.change('visitor',{...follow,clubId:privateClub,enabled:false});
    assert.equal((await store.groups('visitor',privateClub)).topics.find(t=>t.id===privateTopic).following,false);
  }finally{await db.close();}
});
