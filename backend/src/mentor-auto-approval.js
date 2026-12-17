import { randomUUID, timingSafeEqual } from 'node:crypto';
import { isEmail } from './http.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function mentorVerifierConfig(env = process.env) {
 const key=env.MENTOR_VERIFIER_CALLBACK_KEY;
 if(typeof key!=='string'||!/^[a-f\d]{64}$/i.test(key))return null;
 try{
  const start=new URL(env.MENTOR_VERIFIER_START_URL);
  return start.protocol==='https:'&&!start.username&&!start.password&&!start.hash?{key,start}:null;
 }catch{return null;}
}

export function mentorVerifierAuthorized(headers,config) {
 const supplied=headers.authorization?.match(/^Bearer ([a-f\d]{64})$/i)?.[1];
 return Boolean(config&&supplied&&timingSafeEqual(Buffer.from(supplied),Buffer.from(config.key)));
}

export async function readMentorAutoApproval(db,lock='') {
 const sql='SELECT enabled,generation FROM mentor_auto_approval WHERE singleton=true'+
  (lock==='write'?' FOR UPDATE':lock==='read'?' FOR SHARE':'');
 return (await db.query(sql)).rows[0]??{enabled:false,generation:null};
}

export async function writeMentorAutoApproval(db,actor,enabled,config) {
 const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};
 if(typeof enabled!=='boolean')fail('Choose on or off.',400);
 if(enabled&&!config)fail('Connect a verification provider before turning this on.',409);
 const previous=await readMentorAutoApproval(db,'write');
 if(!previous.generation)fail('Auto-approval setup is incomplete.',503);
 if(previous.enabled!==enabled){
  await db.query('UPDATE mentor_auto_approval SET enabled=$1,generation=$2 WHERE singleton=true',[enabled,randomUUID()]);
  await db.query("INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,'mentor_auto_approval_setting','mentor_verification',$2)",[actor,JSON.stringify({enabled})]);
 }
 return {enabled,connected:Boolean(config)};
}

export function newMentorAutoSubmission(config,setting) {
 return config&&setting?.enabled?{auto_submission:randomUUID(),auto_generation:setting.generation}:null;
}

export function mentorVerifierLink(config,setting,row) {
 if(!config||!setting?.enabled||!row||row.status!=='pending'||!row.auto_submission||row.auto_generation!==setting.generation)return null;
 const url=new URL(config.start);
 url.searchParams.set('submission',row.auto_submission);
 return url.toString();
}

// Only a trusted provider/adapter may assert these results. None are accepted from the applicant app.
export function mentorAttestation(payload) {
 if(typeof payload?.submission!=='string'||!UUID.test(payload.submission))return null;
 const keys=['identityVerified','livenessVerified','applicantMatch','teachingCredentialVerified','registrationVerified'];
 if(!keys.every(k=>typeof payload[k]==='boolean')||!isEmail(payload.verifiedAccountEmail))return null;
 return Object.fromEntries(['submission','verifiedAccountEmail',...keys].map(k=>[k,payload[k]]));
}

export function qualifiesForMentorAutoApproval(row,setting,result) {
 return Boolean(row?.status==='pending'&&setting?.enabled&&row.auto_generation===setting.generation
  &&row.auto_submission===result.submission&&row.email?.toLowerCase()===result.verifiedAccountEmail.toLowerCase()
  &&result.identityVerified&&result.livenessVerified
  &&result.applicantMatch&&result.teachingCredentialVerified&&(!row.sebi_registered||result.registrationVerified));
}
