import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import pg from 'pg';
import sharp from 'sharp';
import { communityFeedStore, createCommunityFeedHandler } from '../src/community-feed.js';

const migration = new URL('../../database/migrations/071_general_community_feed.sql', import.meta.url);
const testEngine = process.env.COMMUNITY_TEST_PGLITE ?? process.env.CLUB_GOVERNANCE_PGLITE;
const testPost = { action:'publish', kind:'post', body:'Only text explicitly published to the General feed.' };

test('Community unavailable fallback is explicit and requires a current onboarded viewer', async () => {
  const store = communityFeedStore(async (sql, args) => {
    if (sql.includes('WITH requirements')) return [{available:false,mediaEnabled:false}];
    if (sql.includes('FROM user_profile')) return args[0] === 'new' ? [] : [{uid:args[0], name:'Viewer', avatar:null}];
    assert.fail('A gated endpoint queried unmigrated feed tables');
  });
  assert.deepEqual(await store.list('member'), { available:false, mediaEnabled:false, socialEnabled:false, viewer:{uid:'member',name:'Viewer',avatar:null},posts:[],page:1,hasMore:false });
  assert.deepEqual(await store.thread('member', randomUUID(), '2'), {available:false,post:null,replies:[],replyPage:2,hasMoreReplies:false});
  await assert.rejects(store.media('member',randomUUID()), {status:404});
  await assert.rejects(store.change('member',testPost), {status:409});
  await assert.rejects(store.list('new'), {status:403});
  await assert.rejects(store.list('member',{filter:'unknown'}), {status:400});
  await assert.rejects(store.list('member',{page:'Infinity'}), {status:400});
});

test('Community API keeps authenticated content, reactions, bookmarks, filters and attachments isolated', {
  skip: !testEngine && !process.env.STREAK_TEST_DATABASE_URL,
}, async () => {
  let db, clean;
  if (testEngine) {
    const { PGlite } = await import(pathToFileURL(testEngine).href);
    db = new PGlite();
    clean = () => db.close();
  } else {
    const schema = 'test_' + randomUUID().replaceAll('-', '');
    const client = new pg.Client({ connectionString: process.env.STREAK_TEST_DATABASE_URL });
    await client.connect();
    await client.query(`CREATE SCHEMA ${schema}; SET search_path TO ${schema};`);
    db = { exec: sql => client.query(sql), query: (sql, params) => client.query(sql, params) };
    clean = async () => { await client.query(`DROP SCHEMA ${schema} CASCADE`); await client.end(); };
  }
  let server;
  const sharedSlug=randomUUID(),unlistedSlug=randomUUID();
  try {
    await db.exec(`
      CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
      CREATE TABLE user_profile (user_id text PRIMARY KEY REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
        display_name text, profile_picture bytea, onboarded_at timestamptz);
      CREATE TABLE portfolios(user_id text PRIMARY KEY,slug uuid,visibility text);
      INSERT INTO ledgerline_accounts VALUES ('alice'),('bob'),('new'),('quiet');
      INSERT INTO user_profile VALUES ('alice','Alice',decode('616263','hex'),now()),('bob','Bob',null,now()),
        ('new','Not onboarded',null,null),('quiet','Not a Community author',null,now());
    `);
    const query = async (sql, values) => (await db.query(sql, values)).rows;
    await query("INSERT INTO portfolios VALUES ('alice',$1,'public'),('bob',$2,'link')",[sharedSlug,unlistedSlug]);
    assert.equal((await communityFeedStore(query).list('alice')).available,false);
    const sql = await readFile(migration,'utf8');
    await db.exec(sql);
    await db.exec(sql);

    // Exercise the same transaction/read serializer as the HTTP handler on the test database.
    const pool = { query: db.query.bind(db), connect: async () => ({ query: db.query.bind(db), release() {} }) };
    const handler = createCommunityFeedHandler(pool, (req,res) => {
      if (req.headers['x-test-viewer']) return {uid:req.headers['x-test-viewer']};
      res.writeHead(401).end();
    });
    server = createServer(handler);
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    const base = 'http://127.0.0.1:' + server.address().port + '/api/community-feed';
    const get = (uid,path='') => fetch(base+path,{headers:uid?{'x-test-viewer':uid}:{}});
    const post = (uid,body) => fetch(base,{method:'POST',headers:{'x-test-viewer':uid,'Content-Type':'application/json'},body:JSON.stringify(body)});
    const ok = async (promise) => {
      const r = await promise;
      const data = await r.json();
      assert.equal(r.status,200,JSON.stringify(data));
      return data;
    };
    assert.equal((await get(null)).status,401);
    assert.equal((await get('new')).status,403);
    assert.equal((await get('alice','?filter=bad')).status,400);
    assert.equal((await get('alice','?page=501')).status,400);
    const initial = await ok(get('alice'));
    assert.deepEqual(initial,{available:true,mediaEnabled:true,socialEnabled:false,participated:false,viewer:{uid:'alice',name:'Alice',avatar:'YWJj'},posts:[],page:1,hasMore:false});
    assert.equal((await post('new',testPost)).status,403);
    assert.equal((await post('alice',{action:'publish',kind:'question',body:'Need title.'})).status,400);
    assert.equal((await post('alice',{action:'publish',kind:'blog',title:'Need body.'})).status,400);
    const one = (await ok(post('alice',{...testPost,body:'<script>plain text only</script>',topic:'Discussion'}))).id;
    const question = (await ok(post('bob',{action:'publish',kind:'question',title:'What works?',body:'Details.',topic:'Education'}))).id;
    const blog = (await ok(post('alice',{action:'publish',kind:'blog',title:'The routine',subtitle:'An approach',body:'Details.'}))).id;
    let list = await ok(get('bob'));
    assert.equal(list.posts.length,3);
    const authored = list.posts.find(p=>p.id===one);
    assert.deepEqual(Object.keys(authored).sort(), ['id','kind','title','subtitle','body','topic','createdAt','authorUid','author','avatar','portfolioSlug','liked','saved','following','likes','replyCount','score','mediaType','fileName','you'].sort());
    assert.equal(authored.author,'Alice');
    assert.equal(authored.body,'<script>plain text only</script>');
    assert.equal(authored.you,false);
    assert.equal(authored.avatar,'YWJj');
    assert.equal(authored.portfolioSlug,sharedSlug);
    assert.equal(list.posts.find(p=>p.id===question).portfolioSlug,null);
    assert.deepEqual((await ok(get('alice','?filter=unanswered'))).posts.map(p=>p.id),[question]);
    assert.deepEqual(new Set((await ok(get('alice','?filter=mine'))).posts.map(p=>p.id)),new Set([one,blog]));
    assert.equal((await ok(get('bob','?filter=following'))).posts.length,0);
    assert.equal((await post('bob',{action:'follow',authorUid:'quiet',enabled:true})).status,404);
    await ok(post('bob',{action:'follow',authorUid:'alice',enabled:true}));
    assert.deepEqual(new Set((await ok(get('bob','?filter=following'))).posts.map(p=>p.id)),new Set([one,blog]));
    await ok(post('bob',{action:'follow',authorUid:'alice',enabled:false}));
    await ok(post('bob',{action:'save',id:one,enabled:true}));
    assert.deepEqual((await ok(get('bob','?filter=saved'))).posts.map(p=>p.id),[one]);
    assert.equal((await ok(get('alice','?filter=saved'))).posts.length,0);
    await ok(post('bob',{action:'like',id:one,enabled:true}));
    await ok(post('bob',{action:'like',id:one,enabled:true}));
    assert.equal((await post('bob',{action:'like',id:one,enabled:'true'})).status,400);
    list = await ok(get('bob','?filter=popular'));
    assert.equal(list.posts[0].id,one);
    assert.equal(list.posts[0].likes,1);
    assert.equal(list.posts[0].liked,true);
    const otherView = await ok(get('alice','?id='+one));
    assert.equal(otherView.post.liked,false);
    assert.equal(otherView.post.saved,false);
    await ok(post('bob',{action:'like',id:one,enabled:false}));

    const parent = (await ok(post('alice',{action:'reply',id:question,body:'A helpful reply.'}))).id;
    assert.equal((await ok(get('alice','?filter=unanswered'))).posts.length,0);
    assert.equal((await post('bob',{action:'reply',id:one,parentId:parent,body:'Wrong thread.'})).status,404);
    const child = (await ok(post('bob',{action:'reply',id:question,parentId:parent,body:'A follow-up.'}))).id;
    const discussion=await ok(get('bob','?id='+question));
    assert.equal(discussion.replies.find(r=>r.id===child).parentId,parent);
    assert.equal(discussion.replies.find(r=>r.id===parent).portfolioSlug,sharedSlug);
    assert.equal(discussion.replies.find(r=>r.id===child).portfolioSlug,null);
    const edit={action:'edit_reply',id:child,body:'Edited reply.'};
    assert.equal((await post('alice',edit)).status,404);
    assert.equal((await post('bob',{...edit,body:''})).status,400);
    await ok(post('bob',edit));
    const edited=await ok(get('bob','?id='+question));
    assert.equal(edited.replyEditingEnabled,true);
    assert.equal(edited.replies.find(r=>r.id===child).body,'Edited reply.');
    assert.equal(edited.replies.find(r=>r.id===child).createdAt,discussion.replies.find(r=>r.id===child).createdAt);
    await query("UPDATE community_feed_replies SET created_at=now()-interval '15 minutes' WHERE id=$1",[child]);
    assert.equal((await post('bob',edit)).status,409);
    assert.equal((await post('bob',{action:'delete_reply',id:parent})).status,404);
    assert.equal((await post('bob',{action:'delete_post',id:one})).status,404);
    await ok(post('alice',{action:'delete_reply',id:parent}));
    assert.deepEqual((await ok(get('bob','?id='+question))).replies.map(r=>[r.id,r.parentId]),[[child,null]]);

    const image = await sharp({create:{width:10,height:10,channels:3,background:'#f3f2ec'}}).png().toBuffer();
    const media = image.toString('base64');
    assert.equal((await post('alice',{...testPost,media:'aW52YWxpZA==',mediaKind:'photo'})).status,400);
    assert.equal((await post('alice',{action:'publish',kind:'question',title:'No photo',body:'Details.',media,mediaKind:'photo'})).status,400);
    const withFile = (await ok(post('alice',{...testPost,media,mediaKind:'photo'}))).id;
    assert.equal((await get(null,'?media='+withFile)).status,401);
    const file = await ok(get('bob','?media='+withFile));
    assert.equal(file.type,'image/jpeg');
    assert.equal((await sharp(Buffer.from(file.data,'base64')).metadata()).format,'jpeg');
    await ok(post('alice',{action:'delete_post',id:withFile}));
    assert.equal((await get('bob','?media='+withFile)).status,404);

    await query(`INSERT INTO community_feed_posts(author_uid,kind,body)
      SELECT 'bob','post','Page test '||n FROM generate_series(1,22) n`,[]);
    const first = await ok(get('bob','?page=1'));
    const second = await ok(get('bob','?page=2'));
    assert.equal(first.posts.length,20);
    assert.equal(first.hasMore,true);
    assert.equal(second.hasMore,false);
    assert.ok(second.posts.every(p=>!first.posts.some(q=>q.id===p.id)));
    const tagsPost=(await ok(post('alice',{...testPost,body:'Reflection:\n#Risk #RISK #Risky #café and https://example.org/#not_a_tag'}))).id;
    const tagsBlog=(await ok(post('bob',{action:'publish',kind:'blog',title:'Trading #risk',subtitle:'Notes #levels',body:'Ignore foo#inside or ##heading.'}))).id;
    await query("INSERT INTO community_feed_posts(author_uid,kind,body) VALUES ('new','post','#ineligible #risk')",[]);
    await ok(post('alice',{action:'reply',id:tagsPost,body:'Replies are searchable elsewhere #replyonly'}));
    const popular=await ok(get('bob','?filter=popular'));
    assert.deepEqual(popular.hashtags,[{tag:'risk',count:2},{tag:'café',count:1},{tag:'levels',count:1},{tag:'risky',count:1}]);
    assert.deepEqual(new Set((await ok(get('bob','?filter=popular&tag=RISK'))).posts.map(p=>p.id)),new Set([tagsPost,tagsBlog]));
    assert.deepEqual((await ok(get('bob','?filter=popular&tag=cafe%CC%81'))).posts.map(p=>p.id),[tagsPost]);
    assert.deepEqual((await ok(get('bob','?filter=popular&tag=ris'))).posts,[]);
    assert.deepEqual((await ok(get('bob','?filter=popular&tag=not_a_tag'))).posts,[]);
    assert.equal((await get('bob','?filter=latest&tag=risk')).status,400);
    assert.equal((await get('bob','?filter=popular&tag=risk%25')).status,400);
    await query("UPDATE user_profile SET onboarded_at=NULL WHERE user_id='alice'",[]);
    assert.equal((await get('bob','?id='+one)).status,404);
    assert.equal((await get('alice')).status,403);
  } finally {
    if (server) await new Promise(resolve=>server.close(resolve));
    await clean();
  }
});
