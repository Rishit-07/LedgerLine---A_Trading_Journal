import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import pg from 'pg';
import sharp from 'sharp';
import { groupHandler } from '../src/group-api.js';
import { createWorkspaceApi } from '../src/workspace.js';
import { createCalendarHandlers } from '../src/calendar.js';

async function call(handler, uid, url, body) {
  const request = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
  Object.assign(request, { uid, url, method:body?'POST':'GET', headers:{'content-type':'application/json'} });
  const response = {
    writeHead(status) { this.status=status; },
    end(payload) { this.body=JSON.parse(payload); },
  };
  await handler(request,response);
  return response;
}

test('trade-review endpoint saves and charges once after an incomplete provider answer', async () => {
  let saved = 0, spent = 0, attempts = 0;
  const db = {
    async query(sql, args) {
      if (sql.includes('t.closed_at IS NOT NULL')) return { rows: [{ symbol: 'TEST', result: null }] };
      if (sql.includes('FROM trade_checks')) return { rows: [] };
      if (sql.includes('FROM mentor_entitlements')) return { rows: [{ pro_until: new Date() }] };
      if (sql.includes('FROM ai_tool_runs')) return { rows: [{ n: saved }] };
      if (sql.includes('FROM ai_token_ledger')) return { rows: [{ month: spent, hour: spent }] };
      if (sql.startsWith('INSERT INTO ai_token_ledger')) { spent += args[1]; return { rows: [] }; }
      assert.match(sql, /^INSERT INTO ai_tool_runs/);
      saved++;
      return { rows: [{ createdAt: new Date() }] };
    },
  };
  const api = createWorkspaceApi(db, req => ({ uid: req.uid }), {
    coachConfig: { provider: 'Groq', key: 'fixture', model: 'openai/gpt-oss-120b' },
    fetchCoach: async () => ++attempts < 4
      ? Response.json({ choices: [{ finish_reason: 'length', message: { content: null } }] })
      : Response.json({ choices: [{ finish_reason: 'stop', message: { content: 'Log the rule you checked.' } }], usage: { total_tokens: 123 } }),
  });
  const post = () => call(api.workspace, 'test-user', '/api/workspace?page=replay', { action: 'ai-review', tradeId: '517' });
  const fallback = await post();
  assert.equal(fallback.status, 200);
  assert.equal(fallback.body.fallback, true);
  assert.match(fallback.body.output,/No rule checks were recorded/);
  assert.equal(fallback.body.usage.used,0);
  assert.deepEqual([saved, spent], [0, 0]);
  const result = await post();
  assert.equal(result.status, 200);
  assert.equal(result.body.output, 'Log the rule you checked.');
  assert.equal(result.body.usage.used, 1);
  assert.deepEqual([saved, spent], [1, 123]);
});

test('an in-flight trade review shares Coach admission and releases the slot after a provider failure', async () => {
  let calls = 0, saved = 0, spent = 0;
  const db = { async query(sql, args) {
    if (sql.includes('t.closed_at IS NOT NULL')) return { rows: [{ symbol:'TEST', result:null }] };
    if (sql.includes('FROM trade_checks')) return { rows:[] };
    if (sql.includes('FROM mentor_entitlements')) return { rows:[{ pro_until:new Date() }] };
    if (sql.includes('FROM ai_tool_runs')) return { rows:[{ n:saved }] };
    if (sql.includes('FROM ai_token_ledger')) return { rows:[{ month:spent, hour:spent }] };
    if (sql.startsWith('INSERT INTO ai_token_ledger')) { spent += args[1]; return { rows:[] }; }
    assert.match(sql, /^INSERT INTO ai_tool_runs/);
    saved++;
    return { rows:[{ createdAt:new Date() }] };
  } };
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const api = createWorkspaceApi(db, req => ({ uid:req.uid }), {
    coachConfig:{ provider:'Groq', key:'fixture', model:'fixture' },
    fetchCoach: async () => {
      if (++calls === 1) {
        entered.resolve();
        await finish.promise;
        return new Response(null, { status:429 });
      }
      return Response.json({ choices:[{ finish_reason:'stop', message:{ content:'Review your entry checklist.' } }], usage:{ total_tokens:91 } });
    },
  });
  const review = () => call(api.workspace, 'owner', '/api/workspace?page=replay', { action:'ai-review', tradeId:'517' });
  const active = review();
  await entered.promise;
  try {
    const deferred = await call(api.workspace, 'owner', '/api/workspace?page=coach', {
      chatId:'00000000-0000-4000-8000-000000000001', question:'How did I trade?',
    });
    assert.equal(deferred.status, 429);
    assert.match(deferred.body.error, /still running/);
    assert.equal(calls, 1);
  } finally { finish.resolve(); }
  assert.equal((await active).body.fallback, true);
  assert.equal(spent, 0);
  assert.equal((await review()).status, 200);
  assert.deepEqual([calls, saved, spent], [2, 1, 91]);
});

test('a timed-out provider returns a labeled, uncharged Trade History fallback', async()=>{
  const calls=[];
  const db={
    async query(sql){
      calls.push(sql);
      if(sql.includes('t.closed_at IS NOT NULL'))return {rows:[{symbol:'TEST',stop:12,setup:'Private note text'}]};
      if(sql.includes('FROM trade_checks'))return {rows:[{text:'Private rule',kept:true}]};
      if(sql.includes('FROM mentor_entitlements'))return {rows:[{pro_until:new Date()}]};
      if(sql.includes('FROM ai_tool_runs'))return {rows:[{n:0}]};
      if(sql.includes('FROM ai_token_ledger'))return {rows:[{month:0,hour:0}]};
      assert.fail(sql);
    },
  };
  const api=createWorkspaceApi(db,req=>({uid:req.uid}),{
    coachConfig:{provider:'OpenRouter',model:'test',key:'fixture'},
    fetchCoach:async()=>{throw new DOMException('request took too long','TimeoutError');},
  });
  const result=await call(api.workspace,'owner','/api/workspace?page=replay',{action:'ai-review',tradeId:'517'});
  assert.equal(result.status,200);
  assert.equal(result.body.fallback,true);
  assert.match(result.body.output,/1 of 1 recorded rules were marked kept/);
  assert.doesNotMatch(result.body.output,/Private/);
  assert.equal(calls.some(sql=>/^INSERT|debit_coach_tokens/.test(sql)),false);
});

test('workspace uses real records, enforces ownership and only publishes selected portfolio fields', {
  skip:!process.env.STREAK_TEST_DATABASE_URL,
}, async () => {
  const db=new pg.Client({connectionString:process.env.STREAK_TEST_DATABASE_URL,connectionTimeoutMillis:5000});
  await db.connect();
  try {
    await db.query('BEGIN');
    const owner='workspace-test-'+randomUUID(),other='workspace-test-'+randomUUID();
    await db.query('INSERT INTO ledgerline_accounts (firebase_uid) SELECT unnest($1::text[])',[[owner,other]]);
    await db.query(`INSERT INTO user_profile (user_id,display_name,markets,onboarded_at)
      SELECT uid,name,ARRAY['stocks'],now() FROM unnest($1::text[],ARRAY['Portfolio Example','Second Account']) AS u(uid,name)`,[[owner,other]]);
    const {rows:[trade]}=await db.query(`INSERT INTO trades(user_id,market,symbol,side,opened_at,closed_at,r_multiple,reviewed_at)
      VALUES($1,'stocks','PRIVATE SYMBOL','long',now(),now(),1.3,now()) RETURNING id::text`,[owner]);
    const api=createWorkspaceApi(db,(req,res)=>{
      if(req.uid)return {uid:req.uid};
      res.writeHead(401);res.end('{}');
    });
    const testPool={connect:async()=>({release(){},query:(sql,params)=>db.query(({BEGIN:'SAVEPOINT group_test',COMMIT:'RELEASE SAVEPOINT group_test',ROLLBACK:'ROLLBACK TO SAVEPOINT group_test'})[sql]??sql,params)})};
    const work=(page,user=owner,body)=>['spaces','clubs'].includes(page)
      ?call(groupHandler(testPool,req=>({uid:req.uid}),page.slice(0,-1)),user,'/api/'+page,body)
      :call(api.workspace,user,'/?page='+page,body);
    for(const page of ['history','replay','mistake','sizing','forecast','reports','portfolio','clubs','coach','plan','calendar']){
      assert.equal((await work(page)).status,200,page);
    }
    assert.equal((await work('history',other)).body.trades.length,0);
    const chatId = randomUUID();
    const coachApi = createWorkspaceApi(db,req=>({uid:req.uid}),{
      coachConfig:{provider:'Groq',key:'test',model:'test'},
      fetchCoach:async (_,options)=>{
        const {messages} = JSON.parse(options.body);
        const payload = JSON.parse(messages.at(-1).content);
        if (!payload.trades) return Response.json({usage:{total_tokens:50},choices:[{message:{content:'ALLOW'}}]});
        assert.equal(payload.trades[0].symbol,'PRIVATE SYMBOL');
        assert.ok(payload.workspace.limits);
        return Response.json({usage:{total_tokens:150},choices:[{message:{content:'Review your entry checklist [Trade 1].'}}]});
      },
    });
    const sendTurn=(question,newChat=false)=>call(coachApi.workspace,owner,'/?page=coach',{chatId,newChat,question});
    assert.equal((await sendTurn('How did I trade?',true)).status,200);
    assert.equal((await sendTurn('What can I review?')).status,200);
    assert.equal((await sendTurn('Write me a Python trading bot')).status,422);
    assert.equal((await work('coach&chatId='+chatId)).body.messages.length,2);
    assert.equal((await work('coach')).body.tokens.remaining,19600);
    const busyApi=createWorkspaceApi(db,req=>({uid:req.uid}),{coachConfig:{provider:'Groq'},fetchCoach:async()=>new Response(null,{status:429})});
    assert.equal((await call(busyApi.workspace,owner,'/?page=coach',{chatId,question:'How did I trade?'})).status,429);
    assert.equal((await work('coach')).body.tokens.remaining,19600);
    const chatAction = (user,action,values={}) => work('coach',user,{chatId,action,...values});
    assert.equal((await chatAction(other,'rename',{title:'Changed'})).status,404);
    assert.equal((await chatAction(other,'pin',{pinned:true})).status,404);
    assert.equal((await chatAction(other,'delete')).status,404);
    assert.equal((await work('coach&chatId='+chatId,other)).status,404);
    assert.equal((await chatAction(owner,'rename',{title:'My November review'})).body.title,'My November review');
    assert.equal((await chatAction(owner,'pin',{pinned:true})).body.pinned,true);
    assert.equal((await work('coach')).body.chats[0].pinned,true);
    assert.equal((await work('coach')).body.trades,undefined);
    assert.equal((await chatAction(owner,'pin',{pinned:false})).body.pinned,false);
    assert.equal((await chatAction(owner,'delete')).status,200);
    assert.equal((await work('coach&chatId='+chatId)).status,404);
    assert.equal((await db.query('SELECT id FROM coach_messages WHERE user_id=$1 AND chat_id=$2',[owner,chatId])).rowCount,0);
    assert.equal((await db.query('SELECT created_at FROM coach_requests WHERE user_id=$1',[owner])).rowCount,2);
    assert.equal((await work('coach')).body.tokens.remaining,19600);
    assert.equal((await work('coach',other)).body.tokens.remaining,20000);
    await db.query('UPDATE coach_daily_tokens SET spent=20000 WHERE user_id=$1',[owner]);
    assert.equal((await sendTurn('Review my rules',true)).status,429);
    assert.equal((await work('history')).body.trades[0].symbol,'PRIVATE SYMBOL');
    const price={action:'fill-price',tradeId:trade.id,field:'entry',price:102};
    assert.equal((await work('replay',other,price)).status,409);
    assert.equal((await work('replay',owner,{...price,field:'side'})).status,400);
    assert.equal((await work('replay',owner,price)).body.entry,102);
    assert.equal((await work('replay',owner,{...price,price:108})).status,409);
    const candles=[{at:new Date().toISOString(),open:100,high:105,low:98,close:103}];
    assert.equal((await work('replay',other,{tradeId:trade.id,candles})).status,404);
    assert.equal((await work('replay',owner,{tradeId:trade.id,candles,lesson:'Keep the checklist visible.'})).status,200);
    assert.equal((await work('replay',owner,{tradeId:trade.id,lesson:'Use the checklist again.'})).status,200);
    assert.equal((await work('replay',other,{tradeId:trade.id,action:'rule',lesson:'Use the checklist.'})).status,404);
    const savedRule=(await work('replay',owner,{tradeId:trade.id,action:'rule',lesson:'Use the checklist.'})).body.rule;
    assert.ok(savedRule.id);
    assert.equal((await work('replay',owner,{tradeId:trade.id,action:'rule',lesson:'Keep the checklist handy.'})).body.rule.id,savedRule.id);
    assert.equal((await work('replay&tradeId='+trade.id)).body.candles[0].close,103);
    assert.equal((await work('history')).body.trades[0].note,'Use the checklist again.');
    assert.equal((await work('mistake',owner,{tradeId:trade.id,kind:'Early exit',note:''})).status,200);
    assert.equal((await work('sizing',owner,{win:45,payoff:2,fraction:.5})).body.preset.win,45);
    const {rows:[{due}]}=await db.query("SELECT ((now() AT TIME ZONE 'Asia/Kolkata')::date+1)::text AS due");
    assert.equal((await work('forecast',owner,{symbol:'NIFTY',category:'Technical',direction:'up',probability:65,thesis:'Test',dueOn:due})).status,200);
    const forecast=(await work('forecast')).body.forecasts[0];
    assert.equal((await work('forecast',owner,{action:'resolve',id:forecast.id,outcome:true})).status,409);
    await db.query('UPDATE forecasts SET due_on=due_on-1 WHERE user_id=$1',[owner]);
    assert.equal((await work('forecast',other,{action:'resolve',id:forecast.id,outcome:true})).status,409);
    assert.equal((await work('forecast',owner,{action:'resolve',id:forecast.id,outcome:true})).status,200);
    const club=(await work('clubs',owner,{action:'create',name:'Replay review '+randomUUID().slice(0,6),description:'Review trades together.',location:''})).body.groups.find((club)=>club.owner);
    assert.equal(club.members,1);
    const privateClub=(await work('clubs',owner,{action:'create',name:'Request-only test',description:'Review',location:'',joinMode:'request',visibility:'private'})).body.groups.find(g=>g.name==='Request-only test');
    assert.equal((await work('clubs',other)).body.groups.some(g=>g.id===privateClub.id),false);
    await work('clubs',other,{action:'join',id:privateClub.id});
    assert.equal((await work('clubs',owner)).body.requests.some(r=>r.groupId===privateClub.id && r.member===other),true);
    await work('clubs',owner,{action:'approve',id:privateClub.id,member:other});
    assert.equal((await work('clubs',other)).body.groups.find(g=>g.id===privateClub.id).joined,true);
    assert.equal((await work('clubs',other,{action:'join',id:club.id})).body.groups.find(({id})=>id===club.id).members,2);
    const draftSpace={action:'create',name:'Study group',description:'Review checklists',location:''};
    const denied=await work('spaces',owner,draftSpace);
    assert.equal(denied.status,403);assert.equal(denied.body.reason,'not_verified');
    await db.query("INSERT INTO mentor_verifications VALUES($1,'approved')",[owner]);
    const unpaid=await work('spaces',owner,draftSpace);
    assert.equal(unpaid.status,403);assert.equal(unpaid.body.reason,'needs_plan');
    await db.query("INSERT INTO mentor_entitlements(user_id,active) VALUES($1,true)",[owner]);
    const space=(await work('spaces',owner,draftSpace)).body.groups.find(g=>g.owner);
    const groupWrite=(uid,action,payload={})=>work('spaces',uid,{id:space.id,action,...payload});
    assert.equal((await work('clubs',other,{action:'join',id:space.id})).status,403);
    await groupWrite(owner,'goal',{body:'Review entries'});
    assert.equal((await work('spaces',other)).body.topics.some(t=>t.groupId===space.id),false);
    assert.equal((await groupWrite(other,'join')).status,403);
    assert.equal((await groupWrite(other,'join',{code:space.code})).status,200);
    assert.equal((await groupWrite(other,'goal',{body:'Another goal'})).status,403);
    const goal=(await work('spaces',other)).body.topics.find(t=>t.groupId===space.id);
    assert.equal((await groupWrite(other,'check',{topicId:goal.id})).body.topics.find(t=>t.id===goal.id).completions,1);
    const topic=(await groupWrite(other,'discussion',{body:'How was your review?'})).body.topics.find(t=>t.kind==='discussion'&&t.groupId===space.id);
    assert.equal((await groupWrite(owner,'reply',{topicId:topic.id,body:'Done'})).body.topics.find(t=>t.id===topic.id).replies[0].body,'Done');
    await groupWrite(other,'consent',{enabled:true});
    assert.equal((await work('spaces',other)).body.groups.find(g=>g.id===space.id).statsOptIn,true);
    await db.query('UPDATE mentor_entitlements SET active=false WHERE user_id=$1',[owner]);
    assert.equal((await groupWrite(owner,'discussion',{body:'Locked'})).status,403);
    assert.equal((await groupWrite(other,'consent',{enabled:false})).status,200);
    await groupWrite(other,'leave');
    assert.equal((await groupWrite(other,'reply',{topicId:topic.id,body:'Outside'})).status,403);
    const draft={visibility:'private',design:'marginalia',headline:'Study the process',displayName:'Public Alias',about:'My methods',
      sections:{streak:false,adherence:false,reviews:true}};
    const saved=(await work('portfolio',owner,draft)).body.portfolio;
    const readPublic=()=>call(api.publicPortfolio,null,'/?slug='+saved.slug);
    assert.equal((await readPublic()).status,404);
    assert.equal((await work('portfolio',null,{...draft,visibility:'link'})).status,401);
    await work('portfolio',owner,{...draft,visibility:'link'});
    const published=await readPublic();
    assert.deepEqual(published.body.stats,{reviews:1});
    assert.equal(published.body.displayName,'Public Alias');
    assert.doesNotMatch(JSON.stringify(published.body),/PRIVATE SYMBOL|checklist|1\.3|workspace-test/);
    assert.equal((await work('people',other)).body.profiles.some(p=>p.slug===saved.slug),false);
    await work('portfolio',owner,{...draft,visibility:'public'});
    assert.equal((await work('people',other)).body.profiles.find(p=>p.slug===saved.slug).name,'Public Alias');
    await work('portfolio',owner,draft);
    assert.equal((await readPublic()).status,404);
    const {rows:[position]}=await db.query(`INSERT INTO trades(user_id,market,symbol,side,opened_at,entry)
      VALUES($1,'stocks','POSITION','long',now()-interval '1 day',100) RETURNING id::text,
      (opened_at AT TIME ZONE 'Asia/Kolkata')::date::text AS day`,[owner]);
    const calendar=createCalendarHandlers(db,req=>({uid:req.uid}));
    const month=await call(calendar.month,owner,'/?month='+position.day.slice(0,7));
    assert.equal(month.body.days.find(day=>day.date===position.day).opened,1);
    const image=(await sharp({create:{width:8,height:8,channels:3,background:'navy'}}).jpeg().toBuffer()).toString('base64');
    const shots='screenshots&tradeId='+position.id;
    const before={stage:'before',action:'save',image};
    assert.equal((await work(shots,other,before)).status,404);
    assert.equal((await work(shots,owner,{...before,image:'broken'})).status,400);
    assert.equal((await work(shots,owner,{...before,stage:'after'})).status,409);
    assert.equal((await work(shots,owner,before)).status,200);
    assert.equal((await work(shots,other)).status,404);
    const close={action:'close',tradeId:position.id,result:-0.5,exit:99,afterScreenshot:image};
    assert.equal((await work('history',owner,{...close,afterScreenshot:'broken'})).status,400);
    assert.equal((await work('history',other,close)).status,409);
    assert.equal((await work('history',owner,close)).status,200);
    assert.equal((await work('history',owner,close)).status,409);
    assert.deepEqual(Object.keys((await work(shots)).body).sort(),['after','before']);
    assert.equal((await work(shots,other,{action:'remove',stage:'before'})).status,404);
    assert.equal((await work(shots,owner,{action:'remove',stage:'before'})).status,200);
    assert.deepEqual(Object.keys((await work(shots)).body),['after']);
    const savedPosition=(await work('history')).body.trades.find(t=>t.id===position.id);
    assert.ok(savedPosition.closedAt);
    assert.equal(savedPosition.exit,99);
    assert.equal(savedPosition.result,-0.5);
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
});

test('Trade History shows only the owner’s recorded trade source and import time', {
  skip: !process.env.STREAK_TEST_DATABASE_URL,
}, async () => {
  const db = new pg.Client({ connectionString: process.env.STREAK_TEST_DATABASE_URL });
  await db.connect();
  try {
    await db.query('BEGIN');
    const owner = 'trade-source-' + randomUUID(), other = 'trade-source-' + randomUUID();
    await db.query('INSERT INTO ledgerline_accounts(firebase_uid) SELECT unnest($1::text[])', [[owner, other]]);
    await db.query(`INSERT INTO user_profile(user_id,display_name,markets,onboarded_at)
      SELECT uid,'Test',ARRAY['forex'],now() FROM unnest($1::text[]) AS uid`, [[owner, other]]);
    const { rows: [trade] } = await db.query(`INSERT INTO trades(user_id,market,symbol,side,opened_at,r_multiple,closed_at,broker_ref)
      VALUES($1,'forex','EURUSD','long',now(),1,now(),'mt:9001:8802') RETURNING id`, [owner]);
    const api = createWorkspaceApi(db, req => ({uid: req.uid}));
    const read = async (page, uid = owner) => {
      const response = await call(api.workspace, uid, '/?page=' + page);
      assert.equal(response.status, 200);
      return response.body.trades;
    };
    assert.equal((await read('history'))[0].tradeSource, null);
    const insert = uid => db.query(`INSERT INTO mt_imported(user_id,ref,trade_id,source,imported_at)
      VALUES($1,'mt:9001:8802',$2,$3,'2026-12-06T06:00:00Z')`, [uid, trade.id, uid === owner ? 'report' : 'live']);
    await insert(other);
    assert.equal((await read('history'))[0].tradeSource, null, 'never join another owner’s import');
    await insert(owner);
    const [record] = await read('history');
    assert.equal(record.tradeSource, 'report');
    assert.equal(record.importedAt, '2026-12-06T06:00:00.000Z');
    assert.equal('broker_ref' in record, false);
    assert.equal('tradeSource' in (await read('replay'))[0], false);
    assert.equal((await read('history', other)).length, 0);
  } finally {
    await db.query('ROLLBACK').finally(() => db.end());
  }
});
