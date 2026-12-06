import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { createCalendarHandlers } from '../src/calendar.js';
import { createOpeningApi } from '../src/opening.js';
import { createDashboardHandler } from '../src/dashboard.js';

const dbUrl = process.env.STREAK_TEST_DATABASE_URL || process.env.BILLING_TEST_DATABASE_URL;
const migration = folder => readFile(new URL('../../database/'+folder+'/087_calendar_trade_duplicates.sql', import.meta.url),'utf8');

test('reviewed Calendar copy is counted once, preserves notes, and can be restored', { skip: !dbUrl }, async (t) => {
  const schema = 'calendar_dupe_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString: dbUrl });
  const db = new pg.Pool({ connectionString: dbUrl, options: '-c search_path='+schema+',public' });
  await admin.query('CREATE SCHEMA ' + schema);
  t.after(async () => { await db.end(); await admin.query('DROP SCHEMA ' + schema + ' CASCADE').finally(() => admin.end()); });
  await db.query(`
    CREATE TABLE user_profile(user_id text PRIMARY KEY, timezone text);
    CREATE TABLE trades(id bigint PRIMARY KEY,user_id text,opened_at timestamptz,closed_at timestamptz,market text,symbol text,side text,
      qty numeric,entry numeric,"exit" numeric,stop numeric,target numeric,r_multiple numeric,setup text, broker_account_id uuid, broker_details jsonb, UNIQUE(user_id,id));
    CREATE TABLE trade_checks(user_id text, trade_id bigint, kept boolean);
    CREATE TABLE journal_entries(id int PRIMARY KEY,user_id text,trade_id bigint,date date,note text,mood text,tags text[],is_rest_day boolean);
    CREATE TABLE rules(user_id text);
    CREATE TABLE mt_imported(user_id text, trade_id bigint, imported_at timestamptz);
    CREATE TABLE notifications(user_id text, kind text, read_at timestamptz);
    INSERT INTO user_profile VALUES ('own','Asia/Kolkata'),('other','Asia/Kolkata');
    INSERT INTO trades(id,user_id,opened_at,closed_at,market,symbol,side,r_multiple) VALUES
      (1,'own','2026-11-30 09:00Z','2026-11-30 10:00Z','forex','EURUSD','long',1),
      (2,'own','2026-11-30 11:00Z','2026-11-30 12:00Z','forex','EURUSD','long',2),
      (3,'own','2026-11-30 11:00Z','2026-11-30 12:30Z','forex','EURUSD','long',NULL),
      (4,'other','2026-11-30 09:00Z','2026-11-30 10:00Z','forex','EURUSD','long',1);
    UPDATE trades SET broker_account_id='11111111-1111-4111-8111-111111111111', broker_details='{"currency":"USD","profit":-1285,"commission":-6.97,"swap":0}' WHERE id IN (1,2);
    UPDATE trades SET broker_account_id='22222222-2222-4222-8222-222222222222' WHERE id=3;
    UPDATE trades SET broker_account_id='33333333-3333-4333-8333-333333333333' WHERE id=4;
    INSERT INTO journal_entries VALUES(1,'own',2,'2026-11-30','Keep this note',NULL,'{}',false);
    INSERT INTO mt_imported VALUES
      ('own',1,now()), ('own',2,now()),
      ('own',3,now()-interval '8 days'), ('own',3,now()),
      ('own',999,now()), ('own',NULL,now()), ('other',4,now());
  `);
  const api=createCalendarHandlers(db, async ({uid})=>({uid}), {now:()=>new Date('2026-12-06T12:00Z')});
  const {opening}=createOpeningApi(db,{authenticate:async ({uid})=>({uid})});
  const intro = async uid => {
    let status, body;
    await opening({uid},{writeHead:s=>{status=s;},end:s=>{body=JSON.parse(s);}});
    assert.equal(status,200);
    return Object.fromEntries(body.rows.map(row=>[row.key,row.value]));
  };
  const call=async (key,query,uid='own')=>{
    let status, body;
    await api[key]({uid,url:'/api/calendar/'+key+'?'+query},{writeHead:s=>{status=s;},end:s=>{body=JSON.parse(s);}});
    assert.equal(status,200);
    return body;
  };
  const november=uid=>call('month','month=2026-11',uid);
  const day=()=>call('day','date=2026-11-30');
  assert.equal((await november()).tradeCount,3); // old schema works before rollout
  assert.deepEqual(await intro('own'),{rules:0,entries:3,imported:2});
  await db.query(await migration('migrations'));
  await assert.rejects(db.query('UPDATE trades SET calendar_duplicate_of=4 WHERE id=2'),{code:'23503'});
  await assert.rejects(db.query('UPDATE trades SET calendar_duplicate_of=id WHERE id=2'),{code:'23514'});
  await db.query('UPDATE trades SET calendar_duplicate_of=1 WHERE id=2');
  const summary=await november();
  assert.equal(summary.tradeCount,2);
  assert.equal(summary.days[0].opened,2);
  assert.equal(summary.netR,1);
  assert.deepEqual(summary.days[0].cash,[{currency:'USD',count:1,gross:-1285,net:-1291.97,complete:true}]);
  const acct='11111111-1111-4111-8111-111111111111';
  assert.equal((await call('month','month=2026-11&account='+acct)).tradeCount,1);
  assert.equal((await call('day','date=2026-11-30&account='+acct)).trades.length,1);
  assert.equal((await call('month','month=2026-11&account=33333333-3333-4333-8333-333333333333')).tradeCount,0);
  assert.equal((await call('month','month=2026-11&account=bad')).tradeCount,0);
  assert.equal((await november('other')).tradeCount,1);
  assert.deepEqual(await intro('own'),{rules:0,entries:2,imported:1});
  assert.deepEqual(await intro('other'),{rules:0,entries:1,imported:1});
  const view=await day();
  assert.equal(view.trades.length,2);
  assert.equal(view.notes[0].note,'Keep this note');
  assert.equal((await db.query('SELECT id FROM trades WHERE id=2')).rowCount,1);
  await db.query(`
    INSERT INTO trades(id,user_id,opened_at,closed_at,market,symbol,side,r_multiple,broker_details) VALUES
      (5,'own','2026-12-01 09:00Z','2026-12-01 10:00Z','stocks','XYZ','long',0.5,NULL),
      (6,'own','2026-11-29 09:00Z','2026-11-29 10:00Z','forex','EURUSD','long',NULL,'{"currency":"USD","profit":30,"commission":-2,"swap":0}');
    INSERT INTO mt_imported VALUES('own',6,now());
  `);
  const mixedNovember=await november();
  assert.equal(mixedNovember.tradeCount,3);
  assert.equal(mixedNovember.days.find(d=>d.date==='2026-11-29').cash[0].net,28);
  const manual=await call('month','month=2026-12');
  assert.equal(manual.tradeCount,1);
  assert.deepEqual(manual.days[0].cash,[]);
  assert.equal((await call('day','date=2026-12-01')).trades[0].result,0.5);
  await db.query('DELETE FROM trades WHERE id IN (5,6)');
  await db.query('DELETE FROM trades WHERE id=1');
  assert.equal((await day()).trades.length,2);
  await db.query(await migration('rollback'));
  assert.equal((await november()).tradeCount,2);
});

test('Dashboard excludes confirmed copies but counts imported and manual trades together', { skip: !dbUrl }, async (t) => {
  const schema = 'dashboard_dupe_' + randomUUID().replaceAll('-', '');
  const admin = new pg.Pool({ connectionString: dbUrl });
  const db = new pg.Pool({ connectionString: dbUrl, options: '-c search_path='+schema+',public' });
  await admin.query('CREATE SCHEMA ' + schema);
  t.after(async () => { await db.end(); await admin.query('DROP SCHEMA ' + schema + ' CASCADE').finally(() => admin.end()); });
  await db.query(`
    CREATE TABLE user_profile(user_id text PRIMARY KEY, display_name text, markets text[],timezone text, risk_per_trade_pct numeric,
      daily_loss_limit_r int,max_trades_per_day int,broker text,onboarded_at timestamptz);
    CREATE TABLE trades(id bigint PRIMARY KEY,user_id text,opened_at timestamptz,closed_at timestamptz,market text,symbol text,side text,
      stop numeric,target numeric,r_multiple numeric,setup text,reviewed_at timestamptz,broker_details jsonb,UNIQUE(user_id,id));
    CREATE TABLE journal_entries(user_id text,trade_id bigint,note text,mood text,tags text[]);
    CREATE TABLE trade_checks(user_id text,trade_id bigint,rule_id bigint,kept boolean);
    CREATE TABLE rules(id bigint,user_id text,rule_key text,text text,hard boolean,position int,active boolean);
    CREATE TABLE plans(user_id text,date date,locked_at timestamptz,levels jsonb,bias text);
    CREATE TABLE streak_state(user_id text,current int);
    CREATE TABLE forecasts(user_id text,probability numeric,outcome boolean,resolved_at timestamptz);
    INSERT INTO user_profile VALUES ('own','Test',ARRAY['forex','stocks'],'UTC',1,2,4,NULL,now());
    INSERT INTO trades(id,user_id,opened_at,closed_at,market,symbol,side,r_multiple,broker_details) VALUES
      (1,'own',now(),now(),'forex','EURUSD','long',1,'{"profit":100,"currency":"USD"}'),
      (2,'own',now(),now(),'forex','EURUSD','long',2,'{"profit":100,"currency":"USD"}'),
      (3,'own',now(),now(),'stocks','XYZ','long',-0.5,NULL);
  `);
  await db.query(await migration('migrations'));
  await db.query('UPDATE trades SET calendar_duplicate_of=1 WHERE id=2');
  const handler=createDashboardHandler(db,async()=>({uid:'own'}));
  let status,body;
  await handler({}, {writeHead:s=>{status=s;},end:s=>{body=JSON.parse(s);}});
  assert.equal(status,200);
  assert.equal(body.monthlyClosedCount,2);
  assert.equal(body.monthlyScoredCount,2);
  assert.equal(body.monthlyBooked,0.5);
  assert.deepEqual(body.monthlyBrokerProfit,[{currency:'USD',profit:100,count:1}]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM trades')).rows[0].n,3);
});
