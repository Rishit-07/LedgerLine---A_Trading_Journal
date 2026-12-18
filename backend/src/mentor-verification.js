import {clientAddress} from './guard.js';
import {createHmac} from 'node:crypto';
import {fields,mentorEvidenceProblem,sectionError,termsVersion} from '../../src/config/mentor-form.js';
import {readJson,send} from './http.js';
import {notify} from './notifications.js';
import {checkSharedImage} from './image-moderation.js';
import {prepareScreenshot,imageRequestLimit} from './trade-screenshots.js';
import {encryptField,decryptField} from './field-crypto.js';
import {triage,TRIAGE_COLUMNS,sharedCounts,reportCounts,rejectionCounts} from './mentor-triage.js';
import {claimMentorDecision} from './mentor-decisions.js';

const keys=fields.flat().map(([name])=>name);
const editable=['draft','needs_info','rejected','revoked'];
const DOC_KINDS=['certificate','id','other'],MAX_DOCS=3;
const STATUSES=['pending','needs_info','approved','rejected','revoked'];
// A verified, explicitly configured identity is required; no built-in admin account.
// REVIEWER_UID can also pin the configured address to one Firebase account.
const normalizedEmail = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
export const isReviewerEmail = email => {
 const configured = normalizedEmail(process.env.REVIEWER_EMAIL);
 return Boolean(configured) && normalizedEmail(email) === configured;
};
export const reviewerIdentity = u => u?.email_verified === true && isReviewerEmail(u.email)
 && (!process.env.REVIEWER_UID?.trim() || u.uid === process.env.REVIEWER_UID.trim());
export const eligibleReviewer = u => reviewerIdentity(u) && u.mfa === true;
// The verified ID token, explicit allowlist, and server-verified two-step proof are sufficient.
// Never grant new Firebase custom claims as a side effect of opening an admin page.
export const reviewer = eligibleReviewer;
const reject=(msg,status=400)=>{throw Object.assign(new Error(msg),{status});};
const maxAttempts=2;
// Keep retry state in the existing review ledger, so deleting a draft cannot reset it.
async function retryPolicy(db,uid){
 const {rows:[policy]}=await db.query(`
  WITH boundary AS (
   SELECT id,action,created_at FROM mentor_review_events
   WHERE actor_id=$1 AND action IN ('retry_cooldown','retry_reset')
   ORDER BY id DESC LIMIT 1
  )
  SELECT (SELECT count(*)::int FROM mentor_review_events
          WHERE actor_id=$1 AND action='submit' AND id>COALESCE((SELECT id FROM boundary),0)) AS attempts,
         (SELECT created_at+interval '72 hours' FROM boundary
          WHERE action='retry_cooldown' AND created_at+interval '72 hours'>now()) AS retry_at
 `,[uid]);
 return policy;
}
async function checkEvidence(db,row,code=400){
 const {rows:documents}=await db.query('SELECT DISTINCT kind FROM mentor_documents WHERE verification_id=$1',[row.id]);
 const problem=mentorEvidenceProblem({...row,documents});
 if(problem)reject(problem,code);
}

async function markRetryBoundary(db,row,action){
 await db.query('INSERT INTO mentor_review_events(verification_id,actor_id,action) VALUES($1,$2,$3)',
  [row.id,row.user_id,action]);
}

function view(row){
 if(!row)return {status:'draft',step:0};
 const {accepted_ip_hash,reviewer_id,user_id,photo,live_photo,...safe}=row;
 return {...safe,photo:photo?.toString('base64')??null,live_photo:Boolean(live_photo)};
}
export function mentorVerification(pool,authenticate,auth,admin=false){
 return async(req,res)=>{
  const user=await authenticate(req,res);if(!user)return;
  let db;
  try{
   if(admin&&!await reviewer(user,auth))return send(res,403,{error:'Reviewer access required.'});
   const url=new URL(req.url,'http://localhost');
   if(req.method==='GET'){
    if(!admin){
     if(url.searchParams.get('preview')==='live-photo'){
      // Identity evidence is fetched only for the signed-in applicant, never in the normal draft payload.
      const {rows:[r]}=await pool.query('SELECT status,live_photo FROM mentor_verifications WHERE user_id=$1',[user.uid]);
      if(!r || !editable.includes(r.status))return send(res,404,{error:'Photo unavailable.'});
      return send(res,200,{live_photo_preview:r.live_photo?decryptField(r.live_photo):null});
     }
     const {rows:[r]}=await pool.query('SELECT * FROM mentor_verifications WHERE user_id=$1',[user.uid]);
     const phone = r?.phone || user.phone_number || (await pool.query('SELECT contact_phone FROM user_profile WHERE user_id=$1',[user.uid])).rows[0]?.contact_phone;
     const documents=r?(await pool.query('SELECT id,kind,label FROM mentor_documents WHERE verification_id=$1 ORDER BY created_at',[r.id])).rows:[];
     const policy=await retryPolicy(pool,user.uid);
     return send(res,200,{...view(r),documents,retry_at:policy.retry_at,phone:phone || null,email:user.email});
    }
    const id=url.searchParams.get('id');
    if(!id){
     const wanted=url.searchParams.get('status');const only=STATUSES.includes(wanted)?wanted:null;
     const items=(await pool.query("SELECT id,display_name,full_name,email,status,submitted_at,next_review_at,(live_photo IS NOT NULL) AS has_live_photo,(SELECT count(*)::int FROM mentor_documents d WHERE d.verification_id=mentor_verifications.id) AS documents FROM mentor_verifications WHERE status=ANY($1) ORDER BY (status='pending') DESC,next_review_at NULLS LAST,submitted_at LIMIT 200",[only?[only]:STATUSES])).rows;
     const counts=Object.fromEntries((await pool.query("SELECT status,count(*)::int n FROM mentor_verifications WHERE status=ANY($1) GROUP BY status",[STATUSES])).rows.map(c=>[c.status,c.n]));
     // Automatic checks help the reviewer choose where to look first. They never change a status.
     try{
      const ids=items.map(i=>i.id);
      const rowsFor=(await pool.query(`SELECT ${TRIAGE_COLUMNS} FROM mentor_verifications WHERE id::text=ANY($1)`,[ids])).rows;
      const kinds=new Map();for(const d of (await pool.query('SELECT verification_id::text AS id,kind FROM mentor_documents WHERE verification_id::text=ANY($1)',[ids])).rows)kinds.set(d.id,[...(kinds.get(d.id)??[]),{kind:d.kind}]);
      const [shared,reports,rejected]=await Promise.all([sharedCounts(pool,ids),reportCounts(pool,rowsFor.map(r=>r.user_id)),rejectionCounts(pool,ids)]);
      const byId=new Map(rowsFor.map(r=>[String(r.id),r]));
      for(const item of items){const r=byId.get(String(item.id));if(!r)continue;const t=triage({...r,has_live_photo:item.has_live_photo},{documents:kinds.get(String(item.id))??[],sharedWith:shared.get(String(item.id))??0,openReports:reports.get(r.user_id)??0,earlierRejections:rejected.get(String(item.id))??0});
       item.triage={level:t.level,high:t.flags.filter(f=>f.level==='high').length,warn:t.flags.filter(f=>f.level==='warn').length};}
     }catch{/* The queue still works without the checks. */}
     return send(res,200,{items,counts});
    }
    const {rows:[r]}=await pool.query('SELECT * FROM mentor_verifications WHERE id::text=$1',[id]);if(!r)reject('Application unavailable.',404);
    const events=(await pool.query("SELECT action,reason,created_at FROM mentor_review_events WHERE verification_id=$1 AND action NOT IN ('decision_ready','decision_seen') ORDER BY id DESC",[id])).rows;
    const reports=(await pool.query("SELECT reason,created_at FROM mentor_reports WHERE mentor_id=$1 AND status='open'",[r.user_id])).rows;
    const record=view(r);
    record.live_photo=r.live_photo?decryptField(r.live_photo):null;
    record.documents=(await pool.query('SELECT id,kind,label,image,created_at FROM mentor_documents WHERE verification_id=$1 ORDER BY created_at',[r.id])).rows.map(d=>({...d,image:decryptField(d.image)}));
    // Opening a record shows identity documents, so every opening is written to the append-only log.
    await pool.query("INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,'mentor_view_proof',$2,$3)",[user.uid,String(r.id),JSON.stringify({live_photo:Boolean(r.live_photo),documents:record.documents.length})]);
    let checks=null;
    try{
     const [shared,rep,rej]=await Promise.all([sharedCounts(pool,[String(r.id)]),reportCounts(pool,[r.user_id]),rejectionCounts(pool,[String(r.id)])]);
     checks=triage(r,{documents:record.documents,sharedWith:shared.get(String(r.id))??0,openReports:rep.get(r.user_id)??0,earlierRejections:rej.get(String(r.id))??0});
    }catch{/* The record still opens without the checks. */}
    return send(res,200,{record,events,reports,checks});
   }
   const {data,error}=await readJson(req,admin?4096:imageRequestLimit+24000);if(error||!data)reject('Invalid form.',error??400);
   db=await pool.connect();await db.query('BEGIN');
   if(!admin&&data.action==='claim_decision'){
    const decision=await claimMentorDecision(db,user.uid);
    const retryAt=decision&&decision.status!=='approved'?(await retryPolicy(db,user.uid)).retry_at:null;
    await db.query('COMMIT');
    return send(res,200,{decision:decision?{status:decision.status,reviewer_note:decision.status==='approved'?null:decision.reviewer_note,retry_at:retryAt}:null});
   }
   let r, reviewEvent=data.action;
   if(admin){
    r=(await db.query('SELECT * FROM mentor_verifications WHERE id::text=$1 FOR UPDATE',[data.id])).rows[0];
    if(!r||!['approved','needs_info','rejected','revoked'].includes(data.action))reject('Invalid decision.');
    if(!(r.status==='pending'&&data.action!=='revoked'||r.status==='approved'&&['revoked','approved'].includes(data.action)))reject('Review status has changed.',409);
    if(typeof data.reason!=='string'||data.reason.length>600||(!data.reason.trim()&&data.action!=='approved'))reject('Enter the reason or question.');
    if(r.status==='pending' && data.action==='approved')await checkEvidence(db,r,409);
    await db.query("UPDATE mentor_verifications SET status=$2,reviewer_id=$3,reviewed_at=now(),reviewer_note=$4,next_review_at=CASE WHEN $2='approved' THEN now()+interval '12 months' END WHERE id=$1",[r.id,data.action,user.uid,data.reason.trim()]);
    if(data.action==='approved' && r.status==='pending')await markRetryBoundary(db,r,'retry_reset');
    if(data.action==='rejected' && (await retryPolicy(db,r.user_id)).attempts>=maxAttempts)
     await markRetryBoundary(db,r,'retry_cooldown');
    if(r.status==='pending' && ['approved','rejected','needs_info'].includes(data.action))await markRetryBoundary(db,r,'decision_ready');
    await db.query("UPDATE mentor_reports SET status='reviewed' WHERE mentor_id=$1",[r.user_id]);
    await db.query("INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)",[user.uid,'mentor_'+data.action,String(r.id),JSON.stringify({previous_status:r.status,subject:r.user_id})]);
   }else{
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,19))',[user.uid]);
    await db.query("INSERT INTO mentor_verifications(user_id,status,email) VALUES($1,'draft',$2) ON CONFLICT DO NOTHING",[user.uid,user.email]);
    r=(await db.query('SELECT * FROM mentor_verifications WHERE user_id=$1 FOR UPDATE',[user.uid])).rows[0];
    const policy=await retryPolicy(db,user.uid);
    const evidenceChange=['live_photo','add_document','remove_document'].includes(data.action);
    if(policy.retry_at && (evidenceChange || ['save','submit'].includes(data.action)))
     reject('The verification cooldown is still active. Reopen your application to see when you can apply again.',429);
    if(evidenceChange){
     if(!editable.includes(r.status))reject('This application is already under review or approved.',409);
     if(data.action==='live_photo'){
      let image;try{image=await prepareScreenshot(data.photo);}catch{reject('Take the photo again.');}
      await db.query('UPDATE mentor_verifications SET live_photo=$2,live_photo_at=now() WHERE user_id=$1',[user.uid,encryptField(image.toString('base64'))]);
     }else if(data.action==='add_document'){
      if(!DOC_KINDS.includes(data.kind))reject('Choose what kind of document this is.');
      const label=String(data.label??'').replace(/[\u0000-\u001f]+/g,' ').trim().slice(0,80);
      let image;try{image=await prepareScreenshot(data.image);}catch{reject('Choose a clear photo or scan of the document, as an image under 1 MB.');}
      const {rows:[n]}=await db.query('SELECT count(*)::int c FROM mentor_documents WHERE verification_id=$1',[r.id]);
      if(n.c>=MAX_DOCS)reject('You can upload up to '+MAX_DOCS+' documents. Remove one first.');
      await db.query('INSERT INTO mentor_documents(verification_id,kind,label,image) VALUES($1,$2,$3,$4)',[r.id,data.kind,label,encryptField(image.toString('base64'))]);
     }else await db.query('DELETE FROM mentor_documents WHERE id::text=$1 AND verification_id=$2',[String(data.id),r.id]);
     const documents=(await db.query('SELECT id,kind,label FROM mentor_documents WHERE verification_id=$1 ORDER BY created_at',[r.id])).rows;
     await db.query('COMMIT');return send(res,200,{saved:true,documents});
    }
    if(data.action==='withdraw'){
     if(r.status==='pending')reject('Wait for the reviewer’s decision before withdrawing this application.',409);
     if(!policy.retry_at && policy.attempts>=maxAttempts && r.status==='needs_info')
      await markRetryBoundary(db,r,'retry_cooldown');
     await db.query('DELETE FROM mentor_mail WHERE recipient=$1',[user.email]);
     await db.query('DELETE FROM mentor_reports WHERE mentor_id=$1',[user.uid]);
     await db.query('UPDATE mentor_review_events SET reason=NULL WHERE verification_id=$1',[r.id]);
     await db.query('DELETE FROM mentor_verifications WHERE user_id=$1',[user.uid]);
    }else{
     if(!editable.includes(r.status))reject('This application is already under review or approved.',409);
     if(!['save','submit'].includes(data.action)||!Number.isInteger(data.step)||!fields[data.step])reject('Unknown step.');
     const section=fields[data.step].map(([k])=>k);
     const next={...r,...Object.fromEntries(section.map(k=>[k,data.values?.[k]??null]))};
     for(const i of data.action==='submit'?fields.map((_,i)=>i):[data.step]){const problem=sectionError(next,i);if(problem)reject(problem);}
     if((data.step===0 || data.action==='submit') && !(data.step===0 && data.photo!==undefined ? data.photo : r.photo))
       reject('Take or upload a profile photo.');
     if(data.step===2 || data.action==='submit')await checkEvidence(db,{
      ...r,photo:data.step===0 && data.photo!==undefined?data.photo:r.photo,
     });
     const changed=section.map((k,i)=>k+'=$'+(i+2)).join(',');
     await db.query('UPDATE mentor_verifications SET '+changed+' WHERE user_id=$1',[user.uid,...section.map(k=>next[k])]);
     if(data.step===0&&data.photo!==undefined){
      let photo=null;if(data.photo!==null){try{photo=await prepareScreenshot(data.photo);}catch{reject('Choose a valid photo under 1 MB.');}await checkSharedImage(photo,user.uid);}
      await db.query('UPDATE mentor_verifications SET photo=$2 WHERE user_id=$1',[user.uid,photo]);
     }
     if(data.action==='submit'){
      if(r.status==='needs_info')reviewEvent='resubmit';
      const secret=process.env.MENTOR_IP_HASH_KEY;if(!secret)reject('Verification submission is temporarily unavailable.',503);
      const hash=createHmac('sha256',secret).update(clientAddress(req,process.env.TRUST_PROXY==='true',process.env)).digest('hex');
      await db.query("UPDATE mentor_verifications SET status='pending',submitted_at=now(),terms_version=$2,conduct_version=$2,accepted_at=now(),accepted_ip_hash=$3,email=$4,reviewer_note=NULL WHERE user_id=$1",[user.uid,termsVersion,hash,user.email]);
     }else await db.query('UPDATE mentor_verifications SET step=$2 WHERE user_id=$1',[user.uid,Math.min(4,data.step+1)]);
    }
   }
   if(data.action!=='save'){
    await db.query('INSERT INTO mentor_review_events(verification_id,actor_id,action,reason) VALUES($1,$2,$3,$4)',[r.id,user.uid,reviewEvent,admin?data.reason:null]);
    if(r.email)await db.query('INSERT INTO mentor_mail(recipient,status) VALUES($1,$2)',[r.email,data.action]);
   }
   await db.query('COMMIT');
   if(admin&&r?.user_id){
    const say={approved:['Your mentor verification was approved','You can now activate your mentor plan and create your space.'],rejected:['Your mentor verification was not approved','Open your application to read the reason and see when you can reapply.'],needs_info:['Your mentor application needs more information','Open your application to see what the reviewer asked for.'],revoked:['Your mentor verification was withdrawn','A reviewer withdrew your verified status. Open your application for the note.']}[data.action];
    if(say)await notify(pool,r.user_id,'account',{title:say[0],body:say[1],target:'/mentor-verification',dedupe:'mentor:'+r.id+':'+data.action+':'+Date.now()}).catch(()=>{});
   }
   send(res,200,{saved:true});
  }catch(e){if(db)await db.query('ROLLBACK').catch(()=>{});send(res,e.status??503,{error:e.status?e.message:'Mentor verification is unavailable.'});}finally{db?.release();}
 };
}
