import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import test from 'node:test';
import { promises } from '../../src/config/mentor-form.js';
import { mentorVerification } from '../src/mentor-verification.js';

const owner={uid:'applicant',email:'member@example.test'};
const reviewer={uid:'reviewer',email:'review@example.test',email_verified:true,mfa:true};
const fixture={
 id:'application-id',user_id:owner.uid,email:owner.email,phone:'555',
 full_name:'Example Applicant',display_name:'Example',country:'India',city:'Bengaluru',
 topics:['Journaling'],markets:['Equity'],levels:['Beginner'],languages:['English'],
 bio:'I teach students to reflect on trading decisions using a journal.',
 evidence_links:['https://example.test/lesson'],sample_link:'https://example.test/lesson',
 certifications:'Teaching workshop',past_students_self_reported:12,
 sebi_registered:false,education_only_ack:true,photo:Buffer.from('photo'),live_photo:'saved',
};

function route(status,attempts=0,retry_at=null,docs=[{kind:"id"},{kind:"certificate"}]){
 const row={...fixture,status}, calls=[];
 const pool={async query(sql,args=[]){
  calls.push([sql,args]);
  if(sql.includes('WITH boundary')){assert.match(sql,/interval '72 hours'/);return {rows:[{attempts,retry_at}]};}
  if(sql.startsWith('SELECT * FROM mentor_verifications'))return {rows:[row]};
  if(sql.startsWith('SELECT DISTINCT kind FROM mentor_documents'))return {rows:docs};
  if(sql.startsWith('SELECT id,kind,label'))return {rows:[]};
  return {rows:[]};
 },async connect(){return {...this,release(){}};}};
 return {row,calls,async send(user,data,admin=false){
  const body=data?Buffer.from(JSON.stringify(data)):null;
  const req=Object.assign(Readable.from(body?[body]:[]),{
   method:body?'POST':'GET',url:admin?'/api/mentor-review':'/api/mentor-verification',
   headers:{'content-type':'application/json'},socket:{remoteAddress:'127.0.0.1'},
  });
  const response={writeHead(code){this.code=code;},end(json){this.body=JSON.parse(json);}};
  await mentorVerification(pool,async()=>user,null,admin)(req,response);
  return response;
 }};
}
const changes={action:'submit',step:4,values:{promises}};
const entries=(res,action)=>res.calls.filter(([q,args])=>q.includes('INSERT INTO mentor_review_events')&&args[2]===action);

test('pending verification cannot be changed, repeated or reset by withdrawing',async()=>{
 for(const data of [changes,{action:'save',step:4,values:{promises}},{action:'withdraw'},{action:'remove_document',id:'doc'}]){
  const app=route('pending',1);
  assert.equal((await app.send(owner,data)).code,409);
  assert(!app.calls.some(([q])=>/^UPDATE mentor_verifications|DELETE FROM mentor_verifications/.test(q)));
 }
});

test('first denial allows reapplication, needs-info does not spend that retry, second denial starts a cooldown',async t=>{
 const env=['REVIEWER_EMAIL','REVIEWER_UID','MENTOR_IP_HASH_KEY'].map(k=>[k,process.env[k]]);
 t.after(()=>{for(const [k,v] of env){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 process.env.REVIEWER_EMAIL=reviewer.email; delete process.env.REVIEWER_UID;
 process.env.MENTOR_IP_HASH_KEY=randomBytes(32).toString('hex');
 const first=route('pending',1);
 assert.equal((await first.send(reviewer,{action:'rejected',id:fixture.id,reason:'  '},true)).code,400);
 assert.equal((await first.send(reviewer,{action:'rejected',id:fixture.id,reason:'Add a full lesson.'},true)).code,200);
 assert.equal(entries(first,'retry_cooldown').length,0);
 assert.equal(entries(first,'decision_ready').length,1);
 const retry=route('rejected',1);
 assert.equal((await retry.send(owner,changes)).code,200);
 assert.equal(entries(retry,'submit').length,1);
 const question=route('pending',1);
 assert.equal((await question.send(reviewer,{action:'needs_info',id:fixture.id,reason:'Include a sample.'},true)).code,200);
 assert.equal(entries(question,'decision_ready').length,1);
 assert.equal(entries(question,'retry_cooldown').length,0);
 const missing=route('pending',1,null,[{kind:'other'},{kind:'certificate'}]);
 assert.equal((await missing.send(reviewer,{action:'approved',id:fixture.id,reason:''},true)).code,409);
 assert.equal(entries(missing,'decision_ready').length,0);
 const more=route('needs_info',2);
 assert.equal((await more.send(owner,changes)).code,200);
 assert.equal(entries(more,'resubmit').length,1);
 assert.equal(entries(more,'submit').length,0);
 const second=route('pending',2);
 assert.equal((await second.send(reviewer,{action:'rejected',id:fixture.id,reason:'  No lesson provided.  '},true)).code,200);
 assert.equal(entries(second,'retry_cooldown').length,1);
 assert.deepEqual(entries(second,'retry_cooldown')[0][1],[fixture.id,owner.uid,'retry_cooldown']);
 assert(second.calls.some(([q,args])=>q.includes('reviewer_note=$4')&&args[3]==='No lesson provided.'));

 const approved=route('pending',2);
 assert.equal((await approved.send(reviewer,{action:'approved',id:fixture.id,reason:''},true)).code,200);
 assert.equal(entries(approved,'retry_reset').length,1);
 assert.equal(entries(approved,'decision_ready').length,1);
 const renewal=route('approved');
 assert.equal((await renewal.send(reviewer,{action:'approved',id:fixture.id,reason:''},true)).code,200);
 assert.equal(entries(renewal,'decision_ready').length,0);
});

test('active cooldown survives withdrawing a rejected application and the status response exposes the next date',async()=>{
 const at='2026-12-20T16:00:00.000Z';
 const app=route('rejected',0,at);app.row.reviewer_note='No lesson provided.';
 const response=await app.send(owner);
 assert.equal(response.body.retry_at,at);
 assert.equal(response.body.reviewer_note,'No lesson provided.');
 assert.equal((await app.send(owner,{action:'withdraw'})).code,200);
 const fresh=route('draft',0,at);
 for(const action of [changes,{action:'save',step:0},{action:'live_photo'}])
  assert.equal((await fresh.send(owner,action)).code,429);
 assert.equal(entries(fresh,'submit').length,0);
});

test('the owner cannot submit without each required saved item; duplicates and extra documents do not replace them',async()=>{
 const missingProfile=route('draft');missingProfile.row.photo=null;
 assert.match((await missingProfile.send(owner,changes)).body.error,/profile photo/i);
 const missingSelfie=route('draft');missingSelfie.row.live_photo=null;
 assert.match((await missingSelfie.send(owner,changes)).body.error,/live verification photo/i);
 for(const [docs,match] of [
  [[{kind:'other'},{kind:'certificate'},{kind:'certificate'}],/photo ID/i],
  [[{kind:'id'},{kind:'id'},{kind:'other'}],/proof of teaching/i],
 ]){
  const app=route('draft',0,null,docs);
  const res=await app.send(owner,{...changes,documents:[{kind:'id'},{kind:'certificate'}]});
  assert.equal(res.code,400);
  assert.match(res.body.error,match);
  assert.equal(entries(app,'submit').length,0);
 }
});
