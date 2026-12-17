import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import test from 'node:test';
import {mentorVerification} from '../src/mentor-verification.js';

function fixture(){
 const log=[], state=new Map([['owner',{id:'applicant-1',status:'rejected',reviewer_note:'Show one full lesson.',marker:'decision_ready'}],
  ['mentor',{id:'applicant-2',status:'approved',reviewer_note:'Private approval note',marker:'decision_ready'}],
  ['details',{id:'applicant-5',status:'needs_info',reviewer_note:'Add a sample lesson.',marker:'decision_ready'}],
  ['legacy',{id:'applicant-3',status:'approved'}],['stale',{id:'applicant-4',status:'revoked',marker:'decision_ready'}]]);
 const retryAt='2026-12-20T16:00:00.000Z';
 const db={async query(sql,args){
  log.push([sql,args]);
  if(sql.includes('FROM mentor_verifications WHERE user_id=')){
   assert.match(sql,/FOR UPDATE$/);
   const row=state.get(args[0]);return {rows:row&&['approved','rejected','needs_info'].includes(row.status)?[row]:[]};
  }
  if(sql.includes('SELECT action FROM mentor_review_events')){
   const row=[...state.values()].find(row=>row.id===args[0]);
   return {rows:row?.marker?[{action:row.marker}]:[]};
  }
  if(sql.includes("'decision_seen'")){
   const [id,uid]=args; assert.equal(state.get(uid).id,id);state.get(uid).marker='decision_seen';
  }
  if(sql.includes('WITH boundary'))return {rows:[{retry_at:retryAt}]};
  return {rows:[]};
 },release(){}};
 const pool={async connect(){return db;}};
 return {log, state, retryAt, async claim(uid, extra={}){
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({action:'claim_decision',...extra}))]),{method:'POST',url:'/api/mentor-verification',headers:{'content-type':'application/json'}});
  const res={writeHead(code,headers){this.code=code;this.headers=headers;},end(json){this.body=JSON.parse(json);}};
  const authenticate=async()=>uid?{uid}:null;
  await mentorVerification(pool,authenticate,null)(req,res);
  return res;
 }};
}

test('only the signed-in owner can claim their current review decision; decline reason and retry date are private',async()=>{
 const f=fixture();
 assert.equal((await f.claim(null)).body,undefined);
 assert.equal(f.log.length,0);
 assert.deepEqual((await f.claim('viewer',{uid:'owner',id:'applicant-1'})).body,{decision:null});
 const res=await f.claim('owner');
 assert.equal(res.headers['Cache-Control'],'no-store');
 assert.deepEqual(res.body,{decision:{status:'rejected',reviewer_note:'Show one full lesson.',retry_at:f.retryAt}});
 assert.deepEqual((await f.claim('owner')).body,{decision:null});
 assert(f.log.every(([sql])=>!sql.includes('INSERT INTO mentor_verifications')));
});

test('fresh approval shows once; legacy and revoked applications do not replay a notice',async()=>{
 const f=fixture();
 assert.deepEqual((await f.claim('mentor')).body,{decision:{status:'approved',reviewer_note:null,retry_at:null}});
 for(const name of ['mentor','legacy','stale'])assert.deepEqual((await f.claim(name)).body,{decision:null});
});

test('a request for more information is shown once per review round and never to another account',async()=>{
 const f=fixture();
 assert.deepEqual((await f.claim('viewer',{id:'applicant-5'})).body,{decision:null});
 assert.deepEqual((await f.claim('details')).body,{decision:{status:'needs_info',reviewer_note:'Add a sample lesson.',retry_at:f.retryAt}});
 assert.deepEqual((await f.claim('details')).body,{decision:null});
 const row=f.state.get('details');
 row.status='pending';
 assert.deepEqual((await f.claim('details')).body,{decision:null});
 Object.assign(row,{status:'needs_info',reviewer_note:'Include the full recording.',marker:'decision_ready'});
 assert.equal((await f.claim('details')).body.decision?.reviewer_note,'Include the full recording.');
 assert.deepEqual((await f.claim('details')).body,{decision:null});
});
