import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {createDashboardHandler} from '../src/dashboard.js';

test('dashboard shows only statement totals backed by a report for that account', {
  skip:!process.env.STREAK_TEST_DATABASE_URL,
},async()=>{
 const db=new pg.Client({connectionString:process.env.STREAK_TEST_DATABASE_URL});
 await db.connect();
 try{
  await db.query('BEGIN');
  const uid='dashboard-report-'+randomUUID();
  await db.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES ($1)',[uid]);
  const stale={currency:'USD',netProfit:-3896.52};
  await db.query("INSERT INTO user_profile(user_id,display_name,markets,onboarded_at,mt_statement_net) VALUES($1,'Test',ARRAY['stocks']::text[],now(),$2)",[uid,stale]);
  const handler=createDashboardHandler(db,async()=>({uid}));
  const read=async()=>{
   let status,body;
   await handler({}, {writeHead(code){status=code;},end(data){body=JSON.parse(data);}});
   assert.equal(status,200);
   return body;
  };
  assert.equal((await read()).latestStatementNet,null);
  const {rows:[trade]}=await db.query(`INSERT INTO trades(user_id,opened_at,closed_at,market,symbol,side,r_multiple,broker_ref)
   VALUES($1,now()-interval '30 minutes',now(),'forex','EURUSD','long',1,'mt:123456:7001') RETURNING id`,[uid]);
  await db.query("INSERT INTO mt_imported(user_id,ref,source,trade_id) VALUES($1,'mt:123456:7001','report',$2)",[uid,trade.id]);
  const put=(login)=>db.query('UPDATE user_profile SET mt_statement_net=$2 WHERE user_id=$1',[uid,{...stale,accountLogins:[login]}]);
  await put('789012');
  assert.equal((await read()).latestStatementNet,null);
  await put('123456');
  const dashboard=await read();
  assert.deepEqual(dashboard.latestStatementNet,{...stale,accountLogins:['123456']});
  assert.deepEqual(dashboard.monthlyPnlRows,[{
    symbol:'EURUSD',closedDay:dashboard.day,result:1,cash:null,charges:{},manual:false,
  }]);
  await db.query('DELETE FROM trades WHERE user_id=$1 AND id=$2',[uid,trade.id]);
  const after=await read();
  assert.equal(after.latestStatementNet,null);
  assert.deepEqual(after.monthlyPnlRows,[]);
 }finally{
  await db.query('ROLLBACK').finally(()=>db.end());
 }
});
