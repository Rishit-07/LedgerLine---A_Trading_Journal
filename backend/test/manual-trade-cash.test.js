import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import pg from 'pg';
import { createWorkspaceApi } from '../src/workspace.js';
import { createTradeHandler } from '../src/dashboard.js';
import { createCalendarHandlers } from '../src/calendar.js';
import { manualCashValue } from '../src/manual-trade-cash.js';

test('manual cash validator accepts explicit zero and rejects invalid currencies and amounts',()=>{
  assert.deepEqual(JSON.parse(manualCashValue({amount:0,currency:'USD'})),{amount:0,currency:'USD'});
  for(const v of [{amount:'50',currency:'USD'},{amount:Infinity,currency:'USD'},{amount:4,currency:'BAD'},{amount:1e12,currency:'USD'}])
    assert.throws(()=>manualCashValue(v),{status:400});
});

const databaseUrl=process.env.BILLING_TEST_DATABASE_URL || process.env.STREAK_TEST_DATABASE_URL;
test('cash-only manual trades, broker trades and preserved copies keep their provenance across History and Calendar',
  {skip:!databaseUrl},async t=>{
  const name='manualcash_'+randomUUID().replaceAll('-','');
  const admin=new pg.Pool({connectionString:databaseUrl});
  await admin.query('CREATE SCHEMA '+name);
  const db=new pg.Pool({connectionString:databaseUrl,options:'-c search_path='+name+',public'});
  t.after(async()=>{await db.end();await admin.query('DROP SCHEMA '+name+' CASCADE').finally(()=>admin.end());});
  await db.query(`
    CREATE TABLE user_profile(user_id text PRIMARY KEY, display_name text, markets text[],timezone text,risk_per_trade_pct numeric,
      daily_loss_limit_r int,max_trades_per_day int,onboarded_at timestamptz);
    CREATE TABLE streak_state(user_id text,current int,best int,level int);
    CREATE TABLE trades(id bigint generated always AS identity PRIMARY KEY,user_id text,market text,symbol text,side text,setup text,
      opened_at timestamptz,closed_at timestamptz,entry numeric,"exit" numeric,stop numeric,target numeric,qty numeric,r_multiple numeric,
      reviewed_at timestamptz,broker_details jsonb,broker_ref text,client_request_id uuid,calendar_duplicate_of bigint,
      CONSTRAINT trades_result_or_mt_import CHECK (r_multiple IS NOT NULL OR closed_at IS NULL OR broker_ref IS NOT NULL));
    CREATE TABLE mt_imported(user_id text,ref text,source text,trade_id bigint,imported_at timestamptz);
    CREATE TABLE journal_entries(id int generated always AS identity,user_id text,trade_id bigint,date date,note text,mood text,tags text[] NOT NULL DEFAULT '{}',is_rest_day boolean);
    CREATE TABLE trade_checks(user_id text,trade_id bigint,rule_id bigint,kept boolean);
    CREATE TABLE rules(id bigint,user_id text,active boolean);
    CREATE TABLE trade_screenshots(user_id text,trade_id bigint,stage text,image bytea,UNIQUE(user_id,trade_id,stage));
    INSERT INTO user_profile VALUES ('own','Owner',ARRAY['forex'],'UTC',1,2,4,now()),('other','Other',ARRAY['forex'],'UTC',1,2,4,now());
    INSERT INTO trades (user_id,market,symbol,side,opened_at,closed_at,r_multiple,broker_details,broker_ref) VALUES
      ('own','forex','EURUSD','long','2026-11-30 09:00Z','2026-11-30 10:00Z',2,'{"currency":"USD","profit":100,"commission":-1,"swap":0}','mt:123:300'),
      ('own','forex','EURUSD','long','2026-11-30 09:00Z','2026-11-30 10:00Z',2,NULL,'mt:x:300'),
      ('own','forex','XAUUSD','short','2026-11-30 10:00Z',NULL,NULL,NULL,NULL);
    INSERT INTO mt_imported VALUES ('own','mt:123:300','live',1,now()),('own','mt:x:300','report',2,now());
    UPDATE trades SET calendar_duplicate_of=1 WHERE id=2;
  `);
  const migration=folder=>readFile(new URL('../../database/'+folder+'/088_manual_trade_cash.sql',import.meta.url),'utf8');
  await db.query(await migration('migrations'));
  const auth=async({uid})=>({uid});
  const workspace=createWorkspaceApi(db,auth,{coachConfig:null}).workspace;
  const calendar=createCalendarHandlers(db,auth,{now:()=>new Date('2026-12-06T00:00Z')});
  const direct=createTradeHandler({recomputeStreak:async(uid,operation)=>({
    result:await operation(db,{},new Date('2026-11-30T15:00Z')),streak:{},
  })},auth);
  async function call(handler,url,body,uid='own'){
    const request=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{method:body?'POST':'GET',headers:{'content-type':'application/json'},uid,url});
    let status,result;
    await handler(request,{writeHead:s=>{status=s;},end:b=>{result=JSON.parse(b);}});
    return {status,body:result};
  }
  const history=(body,uid)=>call(workspace,'/api/workspace?page=history',body,uid);
  const list=await history();
  assert.equal(list.status,200);
  assert.deepEqual(list.body.trades.map(t=>t.id).sort(),['1','3']);
  const copies=await call(workspace,'/api/workspace?page=history&copies=1');
  assert.deepEqual(copies.body.trades.map(t=>t.id),['2']);
  const forbidden=await call(workspace,'/api/workspace?page=history&tradeId=2',undefined,'other');
  assert.equal(forbidden.body.trade,null);
  assert.equal((await history({action:'cash',tradeId:'1',manualCash:{amount:500,currency:'USD'}})).status,409);
  const closed=await history({action:'close',tradeId:'3',result:null,manualCash:{amount:-10,currency:'USD'}});
  assert.equal(closed.status,200);
  assert.equal((await history({action:'cash',tradeId:'3',manualCash:{amount:4,currency:'USD'}},'other')).status,409);
  const edited=await history({action:'cash',tradeId:'3',manualCash:{amount:0,currency:'USD'}});
  assert.equal(edited.status,200);
  assert.equal((await history({action:'cash',tradeId:'3',manualCash:null})).status,409);
  const logged=await call(direct,'/api/trades',{requestId:randomUUID(),symbol:'GBPUSD',side:'long',market:'forex',result:null,
    stop:null,target:null,kept:[],manualCash:{amount:5,currency:'USD'}});
  assert.equal(logged.status,200,JSON.stringify(logged.body));
  await db.query("UPDATE trades SET opened_at='2026-11-30 13:00Z',closed_at='2026-11-30 14:00Z' WHERE id=3");
  const month=await call(calendar.month,'/api/calendar/month?month=2026-11');
  assert.equal(month.status,200);
  assert.equal(month.body.tradeCount,3);
  assert.deepEqual(month.body.days[0].cash,[{currency:'USD',count:3,gross:105,net:104,complete:true}]);
  assert.equal((await db.query('SELECT broker_details FROM trades WHERE id=1')).rows[0].broker_details.profit,100);
  await assert.rejects(db.query(await migration('rollback')),{message:/Manual cash is saved/});
});
