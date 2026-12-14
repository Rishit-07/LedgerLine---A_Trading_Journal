import {toolUsage,limitTable} from './usage-limits.js';
import {decryptField} from './field-crypto.js';
import {createRequire} from 'node:module';
import PDFDocument from 'pdfkit';
import {PRICES,REWARD_DISCOUNT_PERCENT,INVOICE_PREPARE_MS} from './billing-config.js';
import {planGraceCutoff} from './entitlements.js';
import {usableDiscount} from './rewards.js';
const features=createRequire(import.meta.url)('../../src/config/plans.ts').plans;
// Prices shown to customers, in dollars, from billing-config.js.
export const plans=Object.fromEntries(Object.entries(features).map(([k,v])=>[k,{features:v.features,monthlyReviews:v.monthlyReviews,monthly:PRICES[k]?.monthly/100||0,yearly:PRICES[k]?.yearly/100||0,intro:PRICES[k]?PRICES[k].intro/100:null}]));

/** The streak discount waiting for this account, for the Billing page to show. Null when there is none. */
export async function rewardDiscount(db,uid){
 const v=await usableDiscount(db,uid,new Date());
 if(!v)return null;
 const {rows:[r]}=await db.query('SELECT use_until FROM reward_vouchers WHERE id=$1',[v.id]);
 return {percent:REWARD_DISCOUNT_PERCENT,useUntil:r.use_until};
}

export async function verified(db,uid){
 return (await db.query("SELECT 1 FROM mentor_verifications WHERE user_id=$1 AND status='approved'",[uid])).rowCount>0;
}
// Project only receipt-safe fields from staff audit. Older rows do not record the
// resulting expiry, and a grant can extend existing access, so do not infer it.
export async function complimentaryAccessHistory(db, uid) {
 const {rows} = await db.query(`SELECT detail->>'plan' AS plan,
    created_at AS "grantedAt", detail->>'activeUntil' AS "activeUntil", id AS audit_id
   FROM admin_audit_log
  WHERE target=$1 AND action='user_grant' AND detail->>'plan' IN ('pro','mentor')
  UNION ALL
  SELECT c.plan, a.created_at AS "grantedAt", coalesce(a.detail->>'activeUntil',c.paid_until::text) AS "activeUntil", a.id AS audit_id
    FROM admin_audit_log a JOIN report_checkouts c ON c.id::text=a.target
   WHERE c.user_id=$1 AND a.action='billing_review_credit'
     AND (a.detail->>'verifiedPayment'='false' OR (a.detail->>'verifiedPayment' IS NULL AND EXISTS
       (SELECT 1 FROM billing_invoices i WHERE i.checkout_id=c.id AND i.transaction_id LIKE 'manual-%')))
  ORDER BY "grantedAt" DESC, audit_id DESC LIMIT 100`, [uid]);
 return rows.map(({plan,grantedAt,activeUntil}) => ({
   plan, grantedAt, activeUntil: typeof activeUntil === 'string' && Number.isFinite(Date.parse(activeUntil)) ? activeUntil : null,
 }));
}

export async function overview(db,user,now=new Date()){
 const uid=user.uid;
 const cutoff = planGraceCutoff(now);
 const [sub,profile,invoices,replays,orders,intro,mentor,payments,pending,complimentaryAccess]=await Promise.all([
  db.query('SELECT valid_until FROM report_subscriptions WHERE user_id=$1 AND valid_until>$2',[uid,cutoff]),
  db.query('SELECT billing_name,address,gstin FROM billing_profiles WHERE user_id=$1',[uid]),
  db.query(`SELECT i.id,i.created_at,i.amount_paise,i.currency,o.method FROM billing_invoices i JOIN report_checkouts o ON o.id=i.checkout_id WHERE o.user_id=$1 AND i.transaction_id NOT LIKE 'manual-%' ORDER BY i.id DESC`,[uid]),
  Promise.resolve(null),
  db.query("SELECT id,plan,method,months,renewal_action,paid_until FROM report_checkouts WHERE user_id=$1 AND paid_until>$2 ORDER BY paid_until DESC",[uid,cutoff]),
  db.query("SELECT plan,count(*)::int n FROM report_checkouts c WHERE c.user_id=$1 AND c.payment_state='paid' AND NOT EXISTS (SELECT 1 FROM billing_invoices legacy WHERE legacy.checkout_id=c.id AND legacy.transaction_id LIKE 'manual-%') AND NOT EXISTS (SELECT 1 FROM billing_refunds r WHERE r.checkout_id=c.id AND r.status<>'cancelled') GROUP BY plan",[uid]),
  db.query('SELECT expires_at FROM mentor_entitlements WHERE user_id=$1 AND active AND (expires_at IS NULL OR expires_at>$2)',[uid,cutoff]),
  db.query(`SELECT c.id::text, c.created_at, c.plan, c.months, c.price_usd_cents, c.payment_state, c.paid_until, c.intro_months>0 AS discounted,
      i.id AS invoice_id, i.transaction_id, i.created_at AS paid_at,
      EXISTS (SELECT 1 FROM billing_refunds r WHERE r.checkout_id=c.id AND r.status<>'cancelled') AS refunded
    FROM report_checkouts c LEFT JOIN billing_invoices i ON i.checkout_id=c.id AND i.transaction_id NOT LIKE 'manual-%' WHERE c.user_id=$1 AND c.method='Crypto'
      AND (c.paid_until IS NULL OR c.payment_state='paid') AND NOT EXISTS (SELECT 1 FROM billing_invoices legacy WHERE legacy.checkout_id=c.id AND legacy.transaction_id LIKE 'manual-%') ORDER BY c.created_at DESC LIMIT 100`,[uid]),
  db.query(`SELECT id::text,plan,months FROM report_checkouts
    WHERE user_id=$1 AND method='Crypto' AND paid_until IS NULL AND
      ((payment_state='waiting' AND expires_at>$2 AND (hosted_url IS NOT NULL OR created_at>$3))
       OR payment_state IN ('confirming','underpaid','needs_review'))
    ORDER BY (payment_state <> 'waiting') DESC, created_at DESC, id DESC LIMIT 1`,[uid,now,new Date(now.getTime()-INVOICE_PREPARE_MS)]),
  complimentaryAccessHistory(db,uid)
 ]);
 const current=mentor.rowCount?'mentor':sub.rowCount?'pro':'free';
 return {plans,discount:await rewardDiscount(db,uid),verified:await verified(db,uid),current,profile:{...profile.rows[0],address:decryptField(profile.rows[0]?.address),gstin:decryptField(profile.rows[0]?.gstin),email:user.email},invoices:invoices.rows,tools:await toolUsage(db,uid,current),limits:limitTable(),orders:orders.rows,payments:payments.rows,complimentaryAccess,pendingCheckout:pending.rows[0]??null,paidCount:Object.fromEntries(['pro','mentor'].map(k=>[k,intro.rows.find(r=>r.plan===k)?.n??0])),activeUntil:current==='free'?null:(current==='mentor'?mentor.rows[0]?.expires_at:sub.rows[0]?.valid_until)??null};
}
export async function grant(db,order,until){
 await db.query("INSERT INTO report_subscriptions (user_id,plan,valid_until) VALUES($1,'pro',$2) ON CONFLICT(user_id) DO UPDATE SET valid_until=greatest(report_subscriptions.valid_until,excluded.valid_until)",[order.user_id,until]);
 if(order.plan==='mentor' && await verified(db,order.user_id)){
  await db.query('INSERT INTO mentor_entitlements VALUES($1,true,$2) ON CONFLICT(user_id) DO UPDATE SET active=true,expires_at=greatest(mentor_entitlements.expires_at,excluded.expires_at)',[order.user_id,until]);
 }
}
export async function invoice(db,order,transaction,amount,credit=0){
 const seller={name:process.env.BILLING_LEGAL_NAME,address:process.env.BILLING_LEGAL_ADDRESS,gstin:process.env.BILLING_GSTIN,sac:process.env.BILLING_SAC};
 const configuredRate=Number(process.env.BILLING_GST_PERCENT);
 const tax=seller.gstin&&Number.isFinite(configuredRate)&&configuredRate>=0?{rate:configuredRate,base:Math.round(amount/(1+configuredRate/100))}:null;
 await db.query("INSERT INTO billing_invoices(checkout_id,transaction_id,amount_paise,credit,currency,details) SELECT $1,$2,$3,$4,'USD',jsonb_build_object('name',p.billing_name,'gstin',p.gstin,'address',p.address,'email',$6::text,'plan',$7::text,'method',$8::text,'seller',$9::jsonb,'tax',$10::jsonb,'quote', $11::jsonb) FROM (VALUES(1)) seed(n) LEFT JOIN billing_profiles p ON p.user_id=$5 ON CONFLICT(transaction_id) DO NOTHING",[order.id,transaction,amount,credit,order.user_id,order.recipient,order.plan,order.method,seller,tax,order.quote??null]);
}
export async function invoicePdf(row){
 const doc=new PDFDocument({margin:56});
 const chunks=[];const result=new Promise((ok,fail)=>{doc.on('data',x=>chunks.push(x));doc.on('end',()=>ok(Buffer.concat(chunks)));doc.on('error',fail);});
 const cur=row.currency||'INR';const d={...row.details,address:decryptField(row.details.address),gstin:decryptField(row.details.gstin)};
 doc.fontSize(24).text(d.seller?.name||'Ledgerline').moveDown().fontSize(16).text('Receipt and invoice LL-'+String(row.id).padStart(6,'0')).fontSize(11);
 for(const line of [new Date(row.created_at).toISOString().slice(0,10),d.seller?.address,d.seller?.gstin&&'Supplier GSTIN '+d.seller.gstin,d.seller?.sac&&'SAC '+d.seller.sac,d.name,d.email,d.address,d.gstin&&'Customer GSTIN '+d.gstin,d.plan+' subscription',d.method,d.tax&&'Taxable value '+cur+' '+(d.tax.base/100).toFixed(2),d.tax&&'GST ('+d.tax.rate+'%) '+cur+' '+((Number(row.amount_paise)-d.tax.base)/100).toFixed(2),Number(row.credit)>0&&'Excess credited: '+row.credit+' '+(d.quote?.coin??''),'Receipt value '+cur+' '+(Number(row.amount_paise)/100).toFixed(2),'Transaction '+row.transaction_id])if(line)doc.moveDown(.5).text(String(line));
 doc.end();return result;
}
