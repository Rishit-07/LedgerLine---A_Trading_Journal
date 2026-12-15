const reviewerEmail = 'reviewer@example.test';
process.env.REVIEWER_EMAIL = reviewerEmail;
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createBillingApi } from '../src/report-billing.js';

const now = new Date('2026-12-15T10:00:00Z');
const until = new Date('2027-01-15T10:00:00Z');
const order = {id:'order-1', method:'Crypto', provider_ref:'1234', user_id:'customer', months:1, plan:'pro', price_usd_cents:1500};
const complete = {payment_id:9876, order_id:order.id, invoice_id:1234, payment_status:'finished', price_amount:15, price_currency:'usd', pay_amount:2, actually_paid:2};

function make({ override = {}, reviewer = true, credited = false } = {}) {
 const writes = []; let fetched=0, paid = credited;
 const pool = {
  query: async (q) => q.includes('FROM report_checkouts') ? { rows: [{ paid_until:paid ? until : null }] } : {rows:[]},
  connect: async () => ({
   release() {},
   async query(q,p) {
    if(q.includes('FOR UPDATE'))return { rows: [{...order, paid_until:paid ? until : null}] };
    if(q.includes('greatest($3'))return { rows:[{until}] };
    if(/^(UPDATE|INSERT)/.test(q))writes.push({q,p});
    if(q==='COMMIT')paid=true;
    return {rows:[]};
   },
  }),
 };
 const { handler } = createBillingApi(pool,{
  now:()=>now,
  env:{ NOWPAYMENTS_API_KEY:'test' },
  authenticate:async()=>({uid:'admin',email:reviewer?(reviewerEmail):'other@example.test',email_verified:true,mfa:true}),
  fetcher:async(url,request)=>{
   fetched++;
   assert.equal(new URL(url).pathname,'/v1/payment/9876');
   assert.equal(request.method,'GET');
   return {ok:true,status:200,text:async()=>JSON.stringify({...complete,...override})};
  },
 });
 const recover=()=>new Promise((resolve,reject)=>{
  const req=Readable.from([Buffer.from(JSON.stringify({id:order.id,action:'recover',paymentId:'9876'}))]);
  Object.assign(req,{method:'POST',url:'/api/billing/needs-review',headers:{'content-type':'application/json'}});
  handler(req,{writeHead(code){this.status=code;},end(body){resolve({status:this.status, body:JSON.parse(body)});}}).catch(reject);
 });
 return {writes,recover,get fetched(){return fetched;}};
}

test('reviewer verifies a missing provider payment and records access, receipt and audit once',async()=>{
 const flow=make();
 assert.equal((await flow.recover()).status,200);
 assert.ok(flow.writes.some(({q,p})=>q.includes('INSERT INTO billing_invoices')&&p[1]==='np-9876'&&p[2]===1500));
 assert.ok(flow.writes.some(({q,p})=>q.includes('INSERT INTO report_subscriptions')&&p[0]==='customer'));
 assert.ok(flow.writes.some(({q,p})=>q.includes('INSERT INTO admin_audit_log')&&p[0]==='admin'&&p[1]==='billing_payment_recovered'));
 const writes=flow.writes.length;
 assert.equal((await flow.recover()).status,409);
 assert.equal(flow.writes.length,writes);
 assert.equal(flow.fetched,1);
});

test('recovery makes no billing writes without reviewer access, matching invoice/order, and full payment',async()=>{
 for(const [override] of [[{order_id:'other'}],[{invoice_id:null}],[{invoice_id:4321}],[{price_amount:14}],[{actually_paid:0}],[{payment_status:'waiting'}]]) {
  const flow=make({override});
  assert.equal((await flow.recover()).status,409);
  assert.equal(flow.writes.length,0);
 }
 const other=make({reviewer:false});
 assert.equal((await other.recover()).status,403);
 assert.equal(other.fetched,0);
 assert.equal(other.writes.length,0);
});
