/* Billing: crypto only, through NOWPayments. Prepaid periods, nothing renews by itself.
   Access is granted only after our server fetches the payment from NOWPayments and finds it finished, for our order and our price. */
import {createHash} from 'node:crypto';
import {verified,overview,grant,invoice,invoicePdf} from './billing-ledger.js';
import {PERIODS,GRACE_DAYS,QUOTE_MINUTES,REMIND_DAYS,priceFor,PRICES,INVOICE_PREPARE_MS,REWARD_DISCOUNT_PERCENT} from './billing-config.js';
import {usableDiscount} from './rewards.js';
import {nowpaymentsReady,createInvoice,getPayment,verifyIpn,classify} from './nowpayments.js';
import {eligibleReviewer} from './mentor-verification.js';
import {notify} from './notifications.js';
import {activePlan} from './entitlements.js';
import {claimPlanCelebration,queuePlanCelebration} from './plan-celebrations.js';
import {readJson,send} from './http.js';

const labelOf=plan=>plan==='mentor'?'Mentor':'Pro';
const fmt=d=>new Date(d).toISOString().slice(0,10);

const cleanId=(value)=>typeof value==='string'&&/^[a-z0-9_-]{1,96}$/i.test(value);
const log=(db,id,source,state,note=null)=>db.query('INSERT INTO payment_events(checkout_id,source,state,note) VALUES($1,$2,$3,$4)',[id,source,state,note]);

/** Add the access period and record an invoice only for a verified payment.
 *  Runs inside the caller's transaction, so access, invoice and log either all happen or none do. */
async function credit(db,order,transactionId,now,source,paidNote=''){
 await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,21))',[order.user_id]);
 const {rows:[s]}=await db.query(`SELECT greatest($3::timestamptz,coalesce((SELECT valid_until FROM report_subscriptions WHERE user_id=$1),$3::timestamptz),
   coalesce((SELECT expires_at FROM mentor_entitlements WHERE user_id=$1 AND active),$3::timestamptz))+make_interval(months=>$2) until`,[order.user_id,order.months,now]);
 await grant(db,order,s.until);
 if(transactionId){
  await db.query("UPDATE report_checkouts SET paid_until=$2,payment_state='paid',needs_review=false,review_note=NULL WHERE id=$1",[order.id,s.until]);
  await invoice(db,order,transactionId,order.price_usd_cents);
  await log(db,order.id,source,'paid','Access until '+fmt(s.until)+paidNote);
 }else{
  // Keep the provider state; paid_until is the existing access/idempotency marker.
  await db.query('UPDATE report_checkouts SET paid_until=$2,needs_review=false WHERE id=$1',[order.id,s.until]);
  await log(db,order.id,source,'credited','Access granted without verified payment until '+fmt(s.until));
 }
 return s.until;
}
// Sent only after the transaction commits, so a rolled-back payment never produces a notice.
const paidNotice=(pool,order,until)=>notify(pool,order.user_id,'billing',{title:labelOf(order.plan)+' is active',body:'Your access runs until '+fmt(until)+'.',target:'/billing',dedupe:'paid:'+order.id}).catch(()=>{});

export function createBillingApi(pool,{authenticate,env=process.env,fetcher=fetch,now=()=>new Date()}){
 /** Apply what NOWPayments says about one order. The update that woke us is never trusted: the payment is fetched from NOWPayments
  *  and must be for this order, at this price, finished. `paymentId` comes from the update, or from an earlier one for the sweep.
  *  The provider is asked outside any transaction, so no database lock is held during a network call. */
 async function settle(orderId,source='webhook',paymentId,recoverBy=null){
  const {rows:[peek]}=await pool.query("SELECT provider_payment_id,price_usd_cents,paid_until FROM report_checkouts WHERE id=$1 AND method='Crypto'",[orderId]);
  if(!peek||peek.paid_until)return peek?.paid_until && recoverBy ? 'already_credited' : null;
  const pid=String(paymentId??peek.provider_payment_id??'');
  if(!pid)return 'waiting';   // nothing has been paid yet, so there is nothing to check
  const payment=await getPayment(env,fetcher,pid);
  // A signed callback can arrive before the payment is visible to the lookup endpoint.
  // Do not acknowledge or deduplicate that callback until the lookup succeeds.
  if(!payment&&source==='webhook')throw new Error('Payment is not yet available from NOWPayments');
  if(!payment || String(payment.order_id)!==String(orderId))return null;
  let result;
  const db=await pool.connect();let until=null,order;
  try{
   await db.query('BEGIN');
   ({rows:[order]}=await db.query("SELECT * FROM report_checkouts WHERE id=$1 FOR UPDATE",[orderId]));
   if(!order||order.method!=='Crypto'){await db.query('COMMIT');return null;}
   if(order.paid_until){await db.query('COMMIT');return recoverBy ? 'already_credited' : 'paid';}   // another delivery got here first
   result=classify(payment,order.id,order.price_usd_cents,order.provider_ref);
   // Reviewer-supplied payment IDs are merely lookup hints. Recovery requires an exact
   // hosted invoice match and a full, finished payment; nothing else changes the order.
   if(recoverBy && (!order.provider_ref || String(payment.invoice_id ?? '')!==String(order.provider_ref) || result.state!=='paid')){
    await db.query('ROLLBACK');
    return null;
   }
   if(order.provider_payment_id!==pid)await db.query('UPDATE report_checkouts SET provider_payment_id=$2 WHERE id=$1',[order.id,pid]);
   if(result.state==='paid')until=await credit(db,order,'np-'+pid,now(),source,result.paid?` · payment ${pid} · ${result.paid}`:` · payment ${pid}`);
   else{
    const flag=['needs_review','underpaid'].includes(result.state);
    if(order.payment_state!==result.state||order.needs_review!==flag){
     await db.query('UPDATE report_checkouts SET payment_state=$2,needs_review=$3,review_note=$4 WHERE id=$1',[order.id,result.state,flag,result.note??null]);
     await log(db,order.id,source,result.state,result.note);
    }
   }
   if(recoverBy){
    await queuePlanCelebration(db,{userId:order.user_id,plan:order.plan,kind:'paid',activeUntil:until,checkoutId:order.id});
    await db.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)',
      [recoverBy,'billing_payment_recovered',order.id,JSON.stringify({paymentId:pid,activeUntil:until})]);
   }
   await db.query('COMMIT');
  }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
  if(until)await paidNotice(pool,order,until);
  return result.state;
 }

 async function webhook(req,res){
  const chunks=[];let size=0;
  for await(const chunk of req.iterator?.({destroyOnReturn:false}) ?? req){size+=chunk.length;if(size>65536){req.resume?.();return send(res,413,{error:'Event too large.'});}chunks.push(chunk);}
  const raw=Buffer.concat(chunks);
  let event;try{event=JSON.parse(raw);}catch{return send(res,400,{error:'Unreadable event.'});}
  if(!verifyIpn(event,req.headers,env))return send(res,401,{error:'Invalid signature.'});
  const orderId=String(event.order_id??''),paymentId=String(event.payment_id??'');
  if(!cleanId(orderId)||!cleanId(paymentId))return send(res,400,{error:'Missing payment details.'});
  // The verified MAC covers canonical JSON, independent of whitespace and key order.
  const key=createHash('sha256').update('nowpayments:canonical:').update(req.headers['x-nowpayments-sig'].trim().toLowerCase()).digest('hex');
  const legacyKey=createHash('sha256').update(raw).digest('hex');
  const remember=()=>pool.query("INSERT INTO webhook_events(provider,event_id) VALUES('nowpayments',$1) ON CONFLICT DO NOTHING",[key]);
  const {rows:seen}=await pool.query("SELECT event_id FROM webhook_events WHERE provider='nowpayments' AND event_id IN ($1,$2)",[key,legacyKey]);
  if(seen.length){
   if(!seen.some(row=>row.event_id===key))await remember(); // Promote a known legacy duplicate without settling it again.
   return send(res,200,{received:true,duplicate:true});
  }
  const {rows:[order]}=await pool.query("SELECT id FROM report_checkouts WHERE id::text=$1 AND method='Crypto'",[orderId]);
  if(!order)return send(res,200,{received:true,ignored:true});   // not one of ours; retrying would never help
  await settle(order.id,'webhook',paymentId);   // throws on failure, so the caller gets a 503 and NOWPayments retries
  await remember();   // only after it was handled
  send(res,200,{received:true});
 }

 async function checkout(req,res,claims){
  if(!nowpaymentsReady(env))return send(res,503,{error:'Checkout is awaiting the payment provider.'});
  const {data,error}=await readJson(req,2048);
  if(error || !data || typeof data!=='object' || Array.isArray(data))
   return send(res,error??400,{error:'Enter a valid plan and period.'});
  const {plan,months}=data;
  if(!['pro','mentor'].includes(plan)||!PERIODS.includes(months))return send(res,400,{error:'Choose a plan and a period.'});
  if(plan==='mentor'&&!await verified(pool,claims.uid))return send(res,403,{reason:'needs_verification',error:'Verify your mentor account first.'});
  // One transaction per account: pick the price and reserve the order, so two tabs cannot both get an intro price that is already spoken for.
  const db=await pool.connect();let order,price;
  try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,21))',[claims.uid]);
   const started=now();
   const {rows:[open]}=await db.query(`SELECT id,hosted_url FROM report_checkouts
     WHERE user_id=$1 AND plan=$2 AND months=$3 AND method='Crypto' AND payment_state IN ('waiting','confirming')
       AND expires_at>$4 AND (hosted_url IS NOT NULL OR created_at>$5)
     ORDER BY (hosted_url IS NOT NULL) DESC, created_at DESC LIMIT 1`,[claims.uid,plan,months,started,new Date(started.getTime()-INVOICE_PREPARE_MS)]);
   if(open){await db.query('COMMIT');return send(res,open.hosted_url?200:202,{id:open.id,url:open.hosted_url});}
   // Payments already made for this plan (refunded ones do not count), plus an open quote that already holds the 30% off, so two tabs cannot both get it.
   const {rows:[recent]}=await db.query("SELECT count(*)::int n FROM report_checkouts WHERE user_id=$1 AND created_at>$2",[claims.uid,new Date(now().getTime()-36e5)]);
   if(recent.n>=12){await db.query('ROLLBACK');return send(res,429,{error:'Too many checkouts just now. Please wait a little and try again.'});}
   const {rows:[u]}=await db.query(`SELECT
     (SELECT count(*) FROM report_checkouts c WHERE c.user_id=$1 AND c.plan=$2 AND c.payment_state='paid'
        AND NOT EXISTS (SELECT 1 FROM billing_invoices legacy WHERE legacy.checkout_id=c.id AND legacy.transaction_id LIKE 'manual-%')
        AND NOT EXISTS (SELECT 1 FROM billing_refunds r WHERE r.checkout_id=c.id AND r.status<>'cancelled'))
     +(SELECT count(*) FROM report_checkouts WHERE user_id=$1 AND plan=$2 AND intro_months>0 AND paid_until IS NULL AND payment_state IN ('waiting','confirming') AND expires_at>$3) n`,[claims.uid,plan,now()]);
   price=priceFor(plan,months,Number(u.n));
   // A claimed streak discount takes 30% off one Pro payment. It is never added on top of the second-payment 30% off.
   if(plan==='pro'&&!price.intro){
    const held=await usableDiscount(db,claims.uid,now(),true);
    if(held){const full=months===12?PRICES.pro.yearly:PRICES.pro.monthly*months;price={cents:Math.round(full*(100-REWARD_DISCOUNT_PERCENT)/100),intro:0,reward:held.id};}
   }
   ({rows:[order]}=await db.query("INSERT INTO report_checkouts(user_id,term,plan,method,months,plan_ref,price_usd_cents,intro_months,recipient,expires_at,created_at) VALUES($1,$2,$3,'Crypto',$4,'nowpayments',$5,$6,$7,$8,$9) RETURNING id",
    [claims.uid,months===12?'yearly':'monthly',plan,months,price.cents,price.intro,claims.email,new Date(started.getTime()+QUOTE_MINUTES*60000),started]));
   if(price.reward)await db.query('UPDATE reward_vouchers SET order_id=$2 WHERE id=$1',[price.reward,order.id]);
   await log(db,order.id,'checkout','waiting',`${months} month(s), ${price.cents} cents${price.intro?' (30% off, second payment)':''}${price.reward?' (30% off, streak reward)':''}`);
   await db.query('COMMIT');
  }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
  try{
   const inv=await createInvoice(env,fetcher,{order:order.id,cents:price.cents,title:`Ledgerline ${labelOf(plan)} · ${months} month${months===1?'':'s'}`});
   await pool.query('UPDATE report_checkouts SET provider_ref=$2,hosted_url=$3 WHERE id=$1',[order.id,inv.id,inv.link]);
   send(res,201,{id:order.id,url:inv.link,cents:price.cents,intro:price.intro>0,reward:Boolean(price.reward)});
  }catch(e){
   console.error('NOWPayments checkout failed:',Number.isInteger(e.status)?e.status:'provider_error');
   await pool.query("UPDATE report_checkouts SET payment_state='failed' WHERE id=$1",[order.id]);await log(pool,order.id,'checkout','failed','Provider refused the invoice'+(e.status?' (HTTP '+e.status+')':'')).catch(()=>{});
   send(res,502,{error:'Could not open checkout. Please try again.'});
  }
 }

 const handler=async(req,res)=>{
  try{
   const url=new URL(req.url,'http://localhost');
   if(url.pathname.endsWith('/webhook'))return await webhook(req,res);
   const claims=await authenticate(req,res);if(!claims)return;
   if(url.pathname.endsWith('/celebration')){
    if(req.method!=='POST')return send(res,405,{error:'Method not allowed.'});
    return send(res,200,{event:await claimPlanCelebration(pool,claims.uid,now())});
   }
   if(url.pathname.endsWith('/overview'))return send(res,200,{...await overview(pool,claims,now()),ready:nowpaymentsReady(env)});
   if(url.pathname.endsWith('/invoice')){
    const {rows:[row]}=await pool.query(`SELECT i.* FROM billing_invoices i JOIN report_checkouts o ON o.id=i.checkout_id WHERE i.id::text=$1 AND o.user_id=$2 AND i.transaction_id NOT LIKE 'manual-%'`,[url.searchParams.get('id'),claims.uid]);
    if(!row)return send(res,404,{error:'Invoice not found.'});
    return send(res,200,{pdf:(await invoicePdf(row)).toString('base64')});
   }
   if(url.pathname.endsWith('/cancel')){
    if(req.method!=='POST')return send(res,405,{error:'Method not allowed.'});
    const {data:body,error}=await readJson(req,1024);
    if(error||!cleanId(body?.id))return send(res,error??400,{error:'Choose a checkout to cancel.'});
    const {rows}=await pool.query("UPDATE report_checkouts SET payment_state='cancelled' WHERE id::text=$1 AND user_id=$2 AND payment_state='waiting' AND paid_until IS NULL RETURNING id",[body.id,claims.uid]);
    if(!rows.length)return send(res,409,{error:'This payment can no longer be cancelled. If you already sent funds, it is checked automatically.'});
    await log(pool,rows[0].id,'user','cancelled','Cancelled by the customer');
    return send(res,200,{cancelled:true});
   }
   if(url.pathname.endsWith('/status')){
    const look=()=>pool.query(`SELECT c.id,c.plan,c.months,c.price_usd_cents,c.hosted_url,c.payment_state,c.expires_at,c.created_at,c.provider_payment_id,
      coalesce(c.paid_until>now(),false) AS confirmed,
      CASE WHEN c.paid_until IS NULL THEN false ELSE EXISTS (
        SELECT 1 FROM payment_events e WHERE e.checkout_id=c.id AND e.source='reviewer' AND e.state IN ('paid','credited')
      ) END AS "reviewCredited"
      FROM report_checkouts c WHERE c.id::text=$1 AND c.user_id=$2`,[url.searchParams.get('id'),claims.uid]).then(r=>r.rows[0]);
    let order=await look();
    if(!order)return send(res,404,{error:'Checkout not found.'});
    // Coming back to the page asks NOWPayments directly, so a late or missed notification never leaves a paid order waiting.
    if(!order.confirmed&&order.provider_payment_id){await settle(order.id,'status').catch(()=>{});order=await look();}
    const {provider_payment_id,created_at,...safe}=order;
    if(!provider_payment_id&&safe.payment_state==='waiting'){
      const tick=now().getTime();
      if(Date.parse(safe.expires_at)<=tick)safe.payment_state='expired';
      else if(!safe.hosted_url&&Date.parse(created_at)+INVOICE_PREPARE_MS<=tick)safe.payment_state='failed';
    }
    return send(res,200,safe);
   }
   if(url.pathname.endsWith('/needs-review')){
    if(!eligibleReviewer(claims))return send(res,403,{error:'Reviewers only.'});
    if(req.method==='GET')return send(res,200,{items:(await pool.query('SELECT id,user_id,plan,months,price_usd_cents,payment_state,review_note,provider_ref,created_at FROM report_checkouts WHERE needs_review ORDER BY created_at DESC LIMIT 100')).rows});
    const {data,error}=await readJson(req,1024);
    if(!error&&data?.action==='recover'){
     if(!cleanId(data.id)||typeof data.paymentId!=='string'||!/^\d{1,24}$/.test(data.paymentId))return send(res,400,{error:'Enter a valid NOWPayments payment ID.'});
     const recovered=await settle(data.id,'reviewer',data.paymentId,claims.uid);
     if(recovered==='already_credited')return send(res,409,{error:'This order already has access credited. No changes were made.'});
     if(recovered!=='paid')return send(res,409,{error:'No completed payment matching this order, invoice and amount was found. No changes were made.'});
     return send(res,200,{ok:true});
    }
    if(error||!cleanId(data?.id)||!['credit','dismiss'].includes(data?.action))return send(res,error??400,{error:'Choose a checkout and a review action.'});
    const id=data.id;
    // Verify independently before taking the checkout lock. An offline or short payment can still be
    // credited by the reviewer, but must not trigger the payment-success animation or an invoice prompt.
    let evidence=null;
    if(data.action==='credit'){
     const {rows:[peek]}=await pool.query(`SELECT id,provider_payment_id FROM report_checkouts
      WHERE id::text=$1 AND method='Crypto' AND needs_review AND paid_until IS NULL`,[id]);
     if(peek?.provider_payment_id && env.NOWPAYMENTS_API_KEY){
      const payment=await getPayment(env,fetcher,peek.provider_payment_id).catch(()=>null);
      if(payment)evidence={providerId:peek.provider_payment_id,payment};
     }
    }
    const db=await pool.connect();let until=null,order,verifiedPayment=false;
    try{
     await db.query('BEGIN');
     ({rows:[order]}=await db.query('SELECT * FROM report_checkouts WHERE id::text=$1 AND needs_review AND paid_until IS NULL FOR UPDATE',[id]));
     if(!order){await db.query('ROLLBACK');return send(res,404,{error:'Nothing to review.'});}
     if(data.action==='credit'){
      verifiedPayment=Boolean(order.method==='Crypto'&&evidence&&evidence.providerId===order.provider_payment_id
        && classify(evidence.payment,order.id,order.price_usd_cents,order.provider_ref).state==='paid');
      until=await credit(db,order,verifiedPayment?'np-'+evidence.providerId:null,now(),'reviewer');
      await queuePlanCelebration(db,{userId:order.user_id,plan:order.plan,kind:verifiedPayment?'paid':'credited',activeUntil:until,checkoutId:order.id});
     }
     else{await db.query("UPDATE report_checkouts SET needs_review=false,payment_state='cancelled' WHERE id=$1",[order.id]);await log(db,order.id,'reviewer','cancelled','Dismissed');}
     await db.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)',[claims.uid,'billing_review_'+data.action,order.id,JSON.stringify({plan:order.plan,months:order.months,...(until?{activeUntil:until,verifiedPayment}:{})})]);
     await db.query('COMMIT');
     if(until)await paidNotice(pool,order,until);
     return send(res,200,{ok:true});
    }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
   }
   if(req.method==='POST')return await checkout(req,res,claims);
   send(res,200,{ready:nowpaymentsReady(env),periods:PERIODS});
  }catch(e){console.error('Billing failed:',e?.message);send(res,503,{error:'Billing is temporarily unavailable.'});}
 };

 /** Scheduled: close unpaid checkouts, re-check ones stuck confirming, remind before a period ends, say when grace starts. */
 async function sweep(){
  const t=now();
  const {rows:gone}=await pool.query("UPDATE report_checkouts SET payment_state='expired' WHERE method='Crypto' AND payment_state='waiting' AND paid_until IS NULL AND ((provider_payment_id IS NULL AND expires_at<$1) OR created_at<$2) RETURNING id",[new Date(t.getTime()-30*60000),new Date(t.getTime()-24*36e5)]);
  for(const g of gone)await log(pool,g.id,'sweep','expired','Checkout window closed');
  const {rows:stuck}=await pool.query("SELECT id FROM report_checkouts WHERE method='Crypto' AND payment_state IN ('waiting','confirming','underpaid') AND provider_payment_id IS NOT NULL AND paid_until IS NULL AND created_at>$1 LIMIT 20",[new Date(t.getTime()-24*36e5)]);
  for(const o of stuck)await settle(o.id,'sweep').catch(()=>{});
  // The latest paid order per account and plan decides whether to remind.
  const {rows:latest}=await pool.query("SELECT DISTINCT ON (user_id,plan) id,user_id,plan,paid_until,renewal_action FROM report_checkouts WHERE method='Crypto' AND paid_until IS NOT NULL ORDER BY user_id,plan,paid_until DESC");
  for(const o of latest){
   const days=(new Date(o.paid_until)-t)/864e5;
   // Once the grace days are over, tell the account it is back on Free (only if nothing else keeps it on a paid plan).
   if(days<=-GRACE_DAYS&&days>-(GRACE_DAYS+30)&&(await activePlan(pool,o.user_id,t)).plan==='free')await notify(pool,o.user_id,'billing',{title:'You are back on the Free plan',body:`Your ${labelOf(o.plan)} plan ended on ${fmt(o.paid_until)}. Your journal and data are kept. Extend any time to get ${labelOf(o.plan)} back.`,target:'/billing',dedupe:`free:${o.id}:${fmt(o.paid_until)}`});
   if(o.renewal_action==='cancel')continue;
   for(const d of REMIND_DAYS)if(days>0&&days<=d)await notify(pool,o.user_id,'billing',{title:`Your ${labelOf(o.plan)} plan ends ${d===1?'tomorrow':'in '+d+' days'}`,body:'Extend it to keep access. Nothing renews by itself.',target:'/billing',dedupe:`remind${d}:${o.id}:${fmt(o.paid_until)}`});
   if(days<=0&&days>-GRACE_DAYS)await notify(pool,o.user_id,'billing',{title:`Your ${labelOf(o.plan)} plan has ended`,body:`You have until ${fmt(new Date(new Date(o.paid_until).getTime()+GRACE_DAYS*864e5))} to extend it.`,target:'/billing',dedupe:`grace:${o.id}:${fmt(o.paid_until)}`});
  }
 }

 /** Hooks the mentor system calls. Prepaid periods cannot be refunded or cut short, so cancelling only stops reminders. */
 const cancelMentorPlan=async uid=>{await pool.query("UPDATE report_checkouts SET renewal_action='cancel' WHERE user_id=$1 AND plan='mentor' AND paid_until>$2",[uid,now()]);};
 const planTerm=async uid=>{const {rows:[o]}=await pool.query("SELECT months FROM report_checkouts WHERE user_id=$1 AND plan='mentor' AND paid_until IS NOT NULL ORDER BY paid_until DESC LIMIT 1",[uid]);return o?.months===12?'yearly':'monthly';};
 return {handler,sweep,cancelMentorPlan,planTerm};
}
