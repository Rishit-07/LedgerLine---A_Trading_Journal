import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {randomBytes,randomUUID} from 'node:crypto';
import {mentorVerification,mentorVerifierCallback} from '../src/mentor-verification.js';
import {mentorVerifierConfig,mentorVerifierLink,newMentorAutoSubmission,writeMentorAutoApproval} from '../src/mentor-auto-approval.js';

const generation=randomUUID(), submission=randomUUID(), key=randomBytes(32).toString('hex');
const config=mentorVerifierConfig({MENTOR_VERIFIER_CALLBACK_KEY:key,MENTOR_VERIFIER_START_URL:'https://verifier.example.test/start'});
const email='mentor@example.test';
const verified={submission,verifiedAccountEmail:email,identityVerified:true,livenessVerified:true,
 applicantMatch:true,teachingCredentialVerified:true,registrationVerified:true};
const application={id:randomUUID(),email,auto_submission:submission,auto_generation:generation,user_id:'applicant',
 status:'pending',photo:Buffer.from([1]),live_photo:'stored',sebi_registered:false};
function database(row={...application}, setting={enabled:true,generation}, docs=[{kind:'id'},{kind:'certificate'}]){
 const calls=[];
 const pool={async query(sql,args=[]){
  calls.push([sql,args]);
  if(sql.startsWith('SELECT enabled'))return {rows:[setting]};
  if(sql.startsWith('SELECT id,user_id,email'))return {rows:[row].filter(r=>r?.auto_submission===args[0])};
  if(sql.startsWith('SELECT DISTINCT kind'))return {rows:docs};
  if(sql.startsWith("UPDATE mentor_verifications SET status='approved'")){
   Object.assign(row,{status:'approved',auto_submission:null,auto_generation:null});
  }
  if(sql.startsWith('UPDATE mentor_auto_approval SET enabled='))Object.assign(setting,{enabled:args[0],generation:args[1]});
  return {rows:[],rowCount:0};
 },async connect(){return {...this,release(){}};}};
 return {pool,calls};
}
async function request(handler,body,token=key){
 const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{
  method:'POST',url:'/api/mentor-verification/webhook',
  headers:{authorization:'Bearer '+token,'content-type':'application/json'},
 });
 const response={writeHead(code){this.code=code;},end(json){this.body=JSON.parse(json);}};
 await handler(req,response);
 return response;
}
const changed=calls=>calls.filter(([sql])=>sql.startsWith('UPDATE mentor_verifications SET status='));
test('provider enrollment opens only when configured and enabled for the current submission',()=>{
 assert.equal(mentorVerifierConfig({}),null);
 assert.equal(mentorVerifierConfig({MENTOR_VERIFIER_CALLBACK_KEY:key,MENTOR_VERIFIER_START_URL:'http://verifier.example.test'}),null);
 const on={enabled:true,generation},off={enabled:false,generation};
 assert.equal(newMentorAutoSubmission(config,off),null);
 assert.notEqual(newMentorAutoSubmission(config,on).auto_submission,submission);
 const url=new URL(mentorVerifierLink(config,on,application));
 assert.equal(url.searchParams.get('submission'),submission);
 assert.equal([...url.searchParams].length,1);
 assert.equal(mentorVerifierLink(config,off,application),null);
 assert.equal(mentorVerifierLink(config,{enabled:true,generation:randomUUID()},application),null);
});
test('cannot enable without connection; turning off rotates generation and logs the reviewer',async()=>{
 const setting={enabled:false,generation}, {pool,calls}=database(undefined,setting);
 await assert.rejects(writeMentorAutoApproval(pool,'reviewer',true,null),{status:409});
 await assert.rejects(writeMentorAutoApproval(pool,'reviewer','true',config),{status:400});
 assert.deepEqual(calls,[]);
 await writeMentorAutoApproval(pool,'reviewer',true,config);
 const enabledGeneration=setting.generation;
 assert.notEqual(enabledGeneration,generation);
 await writeMentorAutoApproval(pool,'reviewer',false,null);
 assert.equal(setting.enabled,false);
 assert.notEqual(setting.generation,enabledGeneration);
 assert.equal(calls.filter(([sql,args])=>sql.includes('mentor_auto_approval_setting')&&args[0]==='reviewer').length,2);
});
test('signed-in applicants and reviewers without two-step cannot change the switch',async()=>{
 const {pool,calls}=database();
 const old=process.env.REVIEWER_EMAIL;
 process.env.REVIEWER_EMAIL='reviewer@example.test';
 try{
  for(const user of [{email:'member@example.test',email_verified:true,mfa:true},{email:'reviewer@example.test',email_verified:true,mfa:false}]){
   const response=await request(mentorVerification(pool,async()=>user,null,true),{action:'set_auto_approval',enabled:true});
   assert.equal(response.code,403);
  }
 }finally{if(old===undefined)delete process.env.REVIEWER_EMAIL;else process.env.REVIEWER_EMAIL=old;}
 assert.deepEqual(calls,[]);
});
test('missing or incorrect provider authorization makes no database call',async()=>{
 const {pool,calls}=database();
 for(const [getConfig,bearer] of [[()=>null,key],[()=>config,randomBytes(32).toString('hex')]]){
  assert.equal((await request(mentorVerifierCallback(pool,{config:getConfig}),verified,bearer)).code,401);
 }
 assert.deepEqual(calls,[]);
});
test('valid result approves once, queues the existing decision and writes the audit log',async()=>{
 const {pool,calls}=database();
 const handler=mentorVerifierCallback(pool,{config:()=>config});
 assert.deepEqual((await request(handler,verified)).body,{received:true});
 assert.equal((await request(handler,verified)).code,200);
 assert.equal(changed(calls).length,1);
 assert.equal(calls.filter(([sql])=>sql.includes("'mentor_auto_approved'")).length,1);
 assert.equal(calls.filter(([sql])=>sql.includes('INSERT INTO mentor_review_events')).length,3);
 assert.equal(calls.filter(([sql])=>sql.includes("mentor_mail")&&sql.includes("'approved'")).length,1);
});
test('off, stale, changed, unproven and mismatched applications remain in manual review',async()=>{
 for(const [row,setting,result,docs] of [
  [application,{enabled:false,generation},verified],
  [application,{enabled:true,generation:randomUUID()},verified],
  [{...application,status:'rejected'},undefined,verified],
  [application,undefined,{...verified,submission:randomUUID()}],
  [application,undefined,{...verified,livenessVerified:false}],
  [application,undefined,{...verified,applicantMatch:false}],
  [application,undefined,{...verified,verifiedAccountEmail:'different@example.test'}],
  [application,undefined,{...verified,teachingCredentialVerified:false}],
  [{...application,sebi_registered:true},undefined,{...verified,registrationVerified:false}],
  [application,undefined,verified,[{kind:'id'}]],
 ]){
  const {pool,calls}=database({...row},setting,docs);
  const handler=mentorVerifierCallback(pool,{config:()=>config});
  assert.deepEqual((await request(handler,result)).body,{received:true});
  assert.equal(changed(calls).length,0);
  assert.equal(calls.filter(([sql])=>sql.includes('mentor_auto_approved')).length,0);
 }
});
test('does not accept string booleans or a missing independently verified email',async()=>{
 const {pool,calls}=database();
 const handler=mentorVerifierCallback(pool,{config:()=>config});
 assert.equal((await request(handler,{...verified,identityVerified:'true'})).code,400);
 assert.equal((await request(handler,{...verified,verifiedAccountEmail:undefined})).code,400);
 assert.deepEqual(calls,[]);
});
