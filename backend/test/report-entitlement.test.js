import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {reportApi} from '../src/reports.js';

test('Reports shares plan grace and preserves past reviews after paid access ends', {skip:!process.env.STREAK_TEST_DATABASE_URL}, async()=>{
 const pool = new pg.Pool({connectionString:process.env.STREAK_TEST_DATABASE_URL});
 const uid = 'report-grace-' + randomUUID();
 const end = new Date('2027-01-05T00:00:00Z');
 let clock = new Date('2027-01-07T23:59:59Z');
 const handler=reportApi(pool,async()=>({uid}),{provider:null,now:()=>clock});
 async function call(url,method,data){
  const req=Readable.from(data?[Buffer.from(JSON.stringify(data))]:[]);
  Object.assign(req,{url,method,headers:{'content-type':'application/json'}});
  let status,body;
  await handler(req,{writeHead:s=>{status=s;},end:b=>{body=JSON.parse(b);}});
  return {status,body};
 }
 try {
  await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)',[uid]);
  await pool.query("INSERT INTO user_profile(user_id,timezone,max_trades_per_day) VALUES($1,'UTC',5)",[uid]);
  await pool.query('INSERT INTO report_preferences(user_id,enabled) VALUES($1,true)',[uid]);
  await pool.query("INSERT INTO report_subscriptions(user_id,plan,valid_until) VALUES($1,'pro',$2)",[uid,end]);
  await pool.query("INSERT INTO ai_reports(user_id,period,kind,input_hash,output,model) VALUES($1,'month','full','fixture',$2,'fixture')",[uid,{summary:'Existing review.'}]);

  assert.equal((await call('/api/reports','GET')).body.pro,true);
  assert.equal((await call('/api/ai/report','POST',{kind:'full',period:'month'})).status,200);

  clock = new Date('2027-01-08T00:00:00Z');
  assert.equal((await call('/api/ai/report','POST',{kind:'full',period:'month'})).status,403);
  const expired=await call('/api/reports','GET');
  assert.equal(expired.body.pro,false);
  assert.equal(expired.body.past[0].output.summary,'Existing review.');

  // A full refund can hard-stop the entitlement instead of starting another grace window.
  clock = new Date('2027-01-06T00:00:00Z');
  await pool.query("UPDATE report_subscriptions SET valid_until=$2::timestamptz-interval '4 days' WHERE user_id=$1",[uid,clock]);
  assert.equal((await call('/api/ai/report','POST',{kind:'full',period:'month'})).status,403);
  assert.equal((await call('/api/ai/report','POST',{kind:'summary'})).status,200);

  await pool.query('INSERT INTO mentor_entitlements(user_id,active,expires_at) VALUES($1,true,$2)',[uid,end]);
  assert.equal((await call('/api/reports/preferences','GET')).body.plan,'mentor');
  await pool.query('UPDATE mentor_entitlements SET active=false WHERE user_id=$1',[uid]);
  assert.equal((await call('/api/reports/preferences','GET')).body.plan,'free');
 } finally {
  await pool.query('DELETE FROM mentor_entitlements WHERE user_id=$1',[uid]);
  await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=$1',[uid]);
  await pool.end();
 }
});
