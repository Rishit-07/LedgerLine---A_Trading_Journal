import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import pg from 'pg';
import {moderationAccount,moderationChange,moderationDenial} from '../src/account-moderation.js';

test('community restriction keeps the private journal and support accessible',()=>{
 const block={kind:'block'};
 for(const path of ['/api/chat','/api/clubs','/api/events','/api/streak/battles/cheer','/api/workspace?page=people','/api/community-feed']){
   assert.equal(moderationDenial(block,'POST',path)?.reason,'account_restricted');
   assert.equal(moderationDenial(block,'GET',path),null);
 }
 assert.equal(moderationDenial(block,'POST','/api/trades'),null);
 assert.equal(moderationDenial(block,'POST','/api/support'),null);
 assert.equal(moderationDenial(block,'PUT','/api/account'),null);
});

test('ban and suspension gate reads and writes; the MFA challenge remains available',()=>{
 for(const kind of ['ban','suspend']){
   const row={kind,until:kind==='suspend'?'2032-02-04T13:00:00Z':null,changedAt:'2032-02-02',reason:'never expose this'};
   assert.equal(moderationDenial(row,'GET','/api/dashboard')?.notice?.kind,kind);
   assert.equal(moderationDenial(row,'POST','/api/events')?.notice?.until,row.until);
   assert.equal(moderationDenial(row,'POST','/api/mfa/verify',{skipSecondStep:true}),null);
   assert.equal(moderationDenial(row,'POST','/api/mfa/setup',{skipSecondStep:true})?.notice?.kind,kind);
   assert.equal(Object.hasOwn(moderationDenial(row,'PUT','/api/account').notice,'reason'),false);
 }
});

test('expiry is server-controlled and only suspended accounts receive an expiry',()=>{
 const now=new Date('2032-02-01T13:00:00Z');
 for(const days of [0,-1,1.25,366,'3',undefined])assert.equal(moderationChange('suspend',days,now),null);
 assert.equal(moderationChange('suspend',2,now).until.toISOString(),'2032-02-03T13:00:00.000Z');
 for(const action of ['ban','block','restore_access'])assert.equal(moderationChange(action,1,now).until,null);
});

const database=process.env.BILLING_TEST_DATABASE_URL;
test('migrated database enforces admin-only, audited transitions and time-based restoration',{skip:!database},async()=>{
 const adminEmail='account-moderation-admin@example.test';
 process.env.REVIEWER_EMAIL=adminEmail;
 const {createAdminUsersApi}=await import('../src/admin-users.js');
 const pool=new pg.Pool({connectionString:database});
 const uid='modtest-'+randomUUID(), reviewerId='reviewer-'+randomUUID();
 let now=new Date(Date.now()-2*86_400_000);
 const actor={email:adminEmail,email_verified:true,admin:true,mfa:true,uid:reviewerId};
 const admin={...actor};
 const api=createAdminUsersApi(pool,{authenticate:async()=>admin,auth:{},now:()=>now});
 async function act(action,days=1,reason='moderation integration fixture'){
  const req=Readable.from([Buffer.from(JSON.stringify({uid,action,days,reason}))]);
  Object.assign(req,{headers:{'content-type':'application/json'},method:'POST',url:'/api/admin-users'});
  let out;
  await api.handler(req,{writeHead(status){this.status=status;},end(body){out={status:this.status,body:JSON.parse(body)};}});
  return out;
 }
 try{
  await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)',[uid]);
  admin.email='non-reviewer@example.test';
  assert.equal((await act('ban')).status,403);
  admin.email=actor.email;
  assert.equal((await act('suspend')).status,200);
  assert.equal((await moderationAccount(pool,uid)).kind,null,'elapsed suspension must be inactive without a job');
  now=new Date();
  assert.equal((await act('suspend',2)).status,200);
  assert.equal((await moderationAccount(pool,uid)).kind,'suspend');
  assert.equal((await act('ban')).status,200);
  assert.equal((await moderationAccount(pool,uid)).kind,'ban');
  assert.equal((await act('block')).status,200);
  assert.equal((await moderationAccount(pool,uid)).kind,'block');
  assert.equal((await act('restore_access')).status,200);
  assert.equal((await moderationAccount(pool,uid)).kind,null);
  assert.equal((await act('restore_access')).status,409);
  const {rows}=await pool.query('SELECT action,detail FROM admin_audit_log WHERE actor_id=$1 AND target=$2 ORDER BY id',[reviewerId,uid]);
  assert.deepEqual(rows.map(r=>r.action),['user_suspend','user_suspend','user_ban','user_block','user_restore_access']);
  assert.equal(rows[2].detail.previous.kind,'suspend');
  assert.ok(rows.every(r=>r.detail.reason==='moderation integration fixture'));
 }finally{
  await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=$1',[uid]);
  await pool.end();
 }
});

test('authentication can read current authenticator enrollment in the existing account lookup', async () => {
  const { moderationAccount } = await import('../src/account-moderation.js');
  const commands=[];
  const current = new Date('2026-12-13T00:00:00Z');
  const db={query:async(sql,params)=>{
    commands.push(sql);
    assert.deepEqual(params,['fixture']);
    return {rows:[sql.includes('user_totp')?{mfaEnrolledAt:current}:{}]};
  }};
  assert.equal((await moderationAccount(db,'fixture',{includeMfa:true})).mfaEnrolledAt,current);
  assert.equal((await moderationAccount(db,'fixture')).mfaEnrolledAt,undefined);
  assert.equal(commands.length,2);
});
