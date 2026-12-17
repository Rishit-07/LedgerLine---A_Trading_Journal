const reviewerEmail = 'reviewer@example.test';
process.env.REVIEWER_EMAIL = reviewerEmail;
// Real flow against a real Postgres: checkout, a signed payment update, extension, perks, replay, refund and the admin view.
// Runs only when BILLING_TEST_DATABASE_URL points at a database that has every migration applied.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import { createBillingApi } from '../src/report-billing.js';
import { createAdminUsersApi } from '../src/admin-users.js';
import { createBillingAdminApi } from '../src/billing-admin.js';
import { signIpn } from '../src/nowpayments.js';
import { activePlan } from '../src/entitlements.js';
import { PRICES } from '../src/billing-config.js';

const url = process.env.BILLING_TEST_DATABASE_URL;
const env = { NOWPAYMENTS_API_KEY: 'key', NOWPAYMENTS_IPN_SECRET: 'secret', PUBLIC_APP_URL: 'https://app.example' };
const DAY = 864e5;

function call(handler, method, path, body, headers = {}) {
  const raw = body === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body));
  const req = Readable.from(raw.length ? [raw] : []); req.method = method; req.url = path;
  req.headers = { 'content-type': 'application/json', ...headers };
  return new Promise((ok, fail) => {
    const res = { writeHead(c) { this.status = c; }, end(t) { ok({ status: this.status, body: t ? JSON.parse(t) : null }); } };
    handler(req, res).catch(fail);
  });
}

test('buy, extend, perks, replay, refund and the admin view', { skip: !url }, async () => {
  const pool = new pg.Pool({ connectionString: url });
  const uid = 'flow-' + randomUUID(), email = uid + '@example.com';
  let clock = new Date('2026-12-03T10:00:00Z');
  const held = new Map();   // what NOWPayments says each payment is
  let pid = 100, waitForInvoice, signalInvoice;
  const fetcher = async (u, init) => {
    const ok = (o) => ({ ok: true, status: 200, text: async () => JSON.stringify(o) });
    if (init.method === 'POST') {
      const b = JSON.parse(init.body);
      if(waitForInvoice){signalInvoice(b.order_id);await waitForInvoice;}
      return ok({ id: 'inv-' + b.order_id.slice(0, 8), invoice_url: 'https://nowpayments.io/payment/?iid=' + b.order_id.slice(0, 8), price_amount: b.price_amount });
    }
    const id = u.split('/').pop();
    return held.has(id) ? ok(held.get(id)) : { ok: false, status: 404, text: async () => '{"message":"nope"}' };
  };
  const api = createBillingApi(pool, { authenticate: async () => ({ uid, email }), env, fetcher, now: () => clock });
  const buy = async (months) => {
    const r = await call(api.handler, 'POST', '/api/billing/checkout', { plan: 'pro', months });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body;
  };
  const pay = async (orderId, cents, over = {}) => {
    const id = String(++pid);
    held.set(id, { payment_id: Number(id), order_id: orderId, payment_status: 'finished', price_amount: cents / 100, price_currency: 'usd', pay_amount: 10, actually_paid: 10, pay_currency: 'usdttrc20', ...over });
    const event = { payment_id: Number(id), order_id: orderId, payment_status: 'finished' };
    const r = await call(api.handler, 'POST', '/api/billing/nowpayments/webhook', event, { 'x-nowpayments-sig': signIpn('secret', event) });
    return { r, id, event };
  };
  await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [uid]);
  try {
    assert.equal((await activePlan(pool, uid, clock)).plan, 'free');

    // 1. First month: full price, $15. Nothing is granted before payment.
    let finish;
    const providerStarted=new Promise(resolve=>{signalInvoice=resolve;});
    waitForInvoice=new Promise(resolve=>{finish=resolve;});
    const firstQuote=buy(1);
    const reservedId=await Promise.race([providerStarted,firstQuote.then(()=>{throw Error('Provider was not invoked');})]);
    try {
      const retry=await call(api.handler,'POST','/api/billing/checkout',{plan:'pro',months:1});
      assert.deepEqual(retry,{status:202,body:{id:reservedId,url:null}},'back/retry reuses the in-flight reservation');
      const returnPage=await call(api.handler,'GET','/api/billing/overview');
      assert.deepEqual(returnPage.body.pendingCheckout,{id:reservedId,plan:'pro',months:1});
      const other=createBillingApi(pool,{authenticate:async()=>({uid:'other-'+uid,email}),env,fetcher,now:()=>clock});
      assert.equal((await call(other.handler,'GET','/api/billing/status?id='+reservedId)).status,404);
    } finally { finish(); waitForInvoice=null; }
    const first = await firstQuote;
    assert.equal(first.cents, 1500); assert.equal(PRICES.pro.monthly, 1500);
    assert.equal((await activePlan(pool, uid, clock)).plan, 'free');
    const again = await call(api.handler, 'POST', '/api/billing/checkout', { plan: 'pro', months: 1 });
    assert.equal(again.body.id, first.id, 'the same open checkout is reused');

    // 2. A payment for the wrong price never unlocks anything.
    const cheat = await pay(first.id, 100);
    assert.equal(cheat.r.status, 200);
    assert.equal((await activePlan(pool, uid, clock)).plan, 'free');
    const { rows: [flagged] } = await pool.query('SELECT needs_review,payment_state FROM report_checkouts WHERE id=$1', [first.id]);
    assert.equal(flagged.needs_review, true);

    // 3. The right payment unlocks Pro for one month.
    const good = await pay(first.id, 1500);
    assert.equal(good.r.status, 200);
    let plan = await activePlan(pool, uid, clock);
    assert.equal(plan.plan, 'pro');
    const end1 = new Date(plan.validUntil);
    assert.ok(Math.abs(end1 - new Date('2027-01-03T10:00:00Z')) < DAY, 'one month from now: ' + end1.toISOString());
    const { rows: [paid] } = await pool.query('SELECT payment_state,needs_review,paid_until FROM report_checkouts WHERE id=$1', [first.id]);
    assert.deepEqual([paid.payment_state, paid.needs_review], ['paid', false]);
    const { rows: [inv] } = await pool.query('SELECT amount_paise FROM billing_invoices WHERE checkout_id=$1', [first.id]);
    assert.equal(Number(inv.amount_paise), 1500);

    // 4. The same update again, and a second payment id for the same order, change nothing.
    await call(api.handler, 'POST', '/api/billing/nowpayments/webhook', good.event, { 'x-nowpayments-sig': signIpn('secret', good.event) });
    await pay(first.id, 1500);
    assert.equal((await pool.query('SELECT 1 FROM billing_invoices WHERE checkout_id=$1', [first.id])).rowCount, 1);
    assert.equal(new Date((await activePlan(pool, uid, clock)).validUntil).getTime(), end1.getTime(), 'a replay never extends twice');

    // 5. Extending adds to the end date. The second payment is 30% off: $10.50.
    clock = new Date('2026-12-20T10:00:00Z');
    const second = await buy(1);
    assert.equal(second.cents, 1050); assert.equal(second.intro, true);
    await pay(second.id, 1050);
    plan = await activePlan(pool, uid, clock);
    assert.ok(Math.abs(new Date(plan.validUntil) - new Date('2027-02-03T10:00:00Z')) < DAY, 'stacked on the old end date: ' + plan.validUntil);

    // 6. Three months at full price extends by three more.
    const third = await buy(3);
    assert.equal(third.cents, 4500);
    await pay(third.id, 4500);
    plan = await activePlan(pool, uid, clock);
    assert.ok(Math.abs(new Date(plan.validUntil) - new Date('2027-05-03T10:00:00Z')) < DAY, 'three more months: ' + plan.validUntil);

    // 7. After the end date and the grace days, access is gone.
    assert.equal((await activePlan(pool, uid, new Date('2027-05-05T00:00:00Z'))).plan, 'pro', 'still in the 3 grace days');
    assert.equal((await activePlan(pool, uid, new Date('2027-05-10T00:00:00Z'))).plan, 'free');

    // 7b. Mentor needs an approved verification first, then unlocks the Mentor plan.
    clock = new Date('2027-06-01T10:00:00Z');
    const blocked = await call(api.handler, 'POST', '/api/billing/checkout', { plan: 'mentor', months: 1 });
    assert.equal(blocked.status, 403);
    await pool.query("INSERT INTO mentor_verifications(user_id,status) VALUES($1,'approved')", [uid]);
    const m = await call(api.handler, 'POST', '/api/billing/checkout', { plan: 'mentor', months: 1 });
    assert.equal(m.status, 201); assert.equal(m.body.cents, PRICES.mentor.monthly);
    await pay(m.body.id, PRICES.mentor.monthly);
    assert.equal((await activePlan(pool, uid, clock)).plan, 'mentor');

    // 8. The customer sees their payments, and the reviewer sees them with details.
    const mine = await call(api.handler, 'GET', '/api/billing/overview');
    assert.equal(mine.body.current, 'mentor');
    assert.equal(mine.body.payments.filter((p) => p.payment_state === 'paid').length, 4);
    const admin = createBillingAdminApi(pool, { authenticate: async () => ({ uid: 'rev', email: reviewerEmail, email_verified: true, mfa: true }), now: () => clock });
    const list = await call(admin.handler, 'GET', '/api/billing-admin?filter=paid&q=' + encodeURIComponent(email));
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.equal(list.body.paymentCount, 4);
    assert.ok(list.body.totals.paid_all >= 3 && list.body.totals.paid_all_cents >= 5000);
    const detail = await call(admin.handler, 'GET', '/api/billing-admin?order=' + first.id);
    assert.ok(detail.body.order.provider_payment_id && detail.body.order.invoice_id);
    assert.ok(detail.body.events.some((e) => e.state === 'paid' && /USDTTRC20/.test(e.note)), 'the coin paid is in the history');

    // 9. A full refund that ends access takes that month back, and shows under Returns.
    clock = new Date('2027-06-05T10:00:00Z');
    const until = async () => new Date((await pool.query('SELECT valid_until FROM report_subscriptions WHERE user_id=$1', [uid])).rows[0].valid_until);
    const before = await until();
    const rf = await call(admin.handler, 'POST', '/api/billing-admin', { action: 'refund', checkoutId: second.id, amountUsd: 10.5, reason: 'goodwill', endsAccess: true, requestId: 'r1', refundTo: 'TXaddress' });
    assert.equal(rf.status, 200, JSON.stringify(rf.body));
    const owed = await call(admin.handler, 'GET', '/api/billing-admin?filter=refunded');
    assert.equal(owed.body.refunds.length, 1); assert.equal(owed.body.totals.refunds_owed_cents, 1050);
    const after = await until();
    assert.ok(Math.abs((before - after) - 30 * DAY) < 2 * DAY, 'the refunded month was taken back: ' + before.toISOString() + ' -> ' + after.toISOString());
    const done = await call(admin.handler, 'POST', '/api/billing-admin', { action: 'refund_sent', refundId: rf.body.id, txRef: '0xabcdef123456' });
    assert.equal(done.status, 200);
    assert.equal((await call(admin.handler, 'GET', '/api/billing-admin')).body.totals.refunds_owed, 0);
  } finally {
    await pool.query('DELETE FROM billing_invoices WHERE checkout_id IN (SELECT id FROM report_checkouts WHERE user_id=$1)', [uid]).catch(() => {});
    await pool.query('DELETE FROM billing_refunds WHERE user_id=$1', [uid]).catch(() => {});
    await pool.query('DELETE FROM report_checkouts WHERE user_id=$1', [uid]).catch(() => {});
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=$1', [uid]).catch(() => {});
    await pool.query('DELETE FROM mentor_entitlements WHERE user_id=$1', [uid]).catch(() => {});
    await pool.query('DELETE FROM mentor_verifications WHERE user_id=$1', [uid]).catch(() => {});
    await pool.query('DELETE FROM report_subscriptions WHERE user_id=$1', [uid]).catch(() => {});
    await pool.end();
  }
});


test('reviewed payments and complimentary grants are claimed once by the recipient', { skip: !url }, async () => {
  const pool = new pg.Pool({ connectionString:url });
  const uid='celebration-'+randomUUID(), other=uid+'-other', email=uid+'@example.com';
  const adminClaims={uid:'test-reviewer',admin:true,mfa:true,email_verified:true,
    email:reviewerEmail};
  const held=new Map();
  const fetcher=async (u, init)=>{
    const ok = (data)=>({ok:true,status:200,text:async()=>JSON.stringify(data)});
    if(init.method==='POST'){
      const entry=JSON.parse(init.body);
      const id='inv-'+entry.order_id;
      return ok({id,invoice_url:'https://nowpayments.io/payment/?iid='+id,price_amount:entry.price_amount});
    }
    const data=held.get(u.split('/').pop());
    return data ? ok(data) : {ok:false,status:404,text:async()=>''};
  };
  // Use the real clock for the checkout status query; never use a live payment provider.
  const as=(user)=>createBillingApi(pool,{authenticate:async()=>({uid:user,email}),env,fetcher}).handler;
  const customer=as(uid), otherAccount=as(other);
  const reviewerBilling=createBillingApi(pool,{authenticate:async()=>adminClaims,env,fetcher}).handler;
  const reviewerUsers=createAdminUsersApi(pool,{authenticate:async()=>adminClaims,auth:{}}).handler;
  const next=(handler=customer)=>call(handler,'POST','/api/billing/celebration',{}).then(r=>{
    assert.equal(r.status,200,JSON.stringify(r.body));
    return r.body.event;
  });
  let sequence=0;
  const heldCheckout=async()=>{
    const result=await call(customer,'POST','/api/billing/checkout',{plan:'pro',months:1});
    assert.equal(result.status,201,JSON.stringify(result.body));
    const { id,cents }=result.body;
    const pid='9'+String(Date.now())+String(++sequence);
    const provider={payment_id:pid,order_id:id,price_amount:cents/100,price_currency:'usd',
      pay_amount:2,pay_currency:'usdttrc20',actually_paid:0,payment_status:'finished'};
    held.set(pid,provider);
    const signal={payment_id:pid,order_id:id};
    const callback=await call(customer,'POST','/api/billing/nowpayments/webhook',signal,{'x-nowpayments-sig':signIpn('secret',signal)});
    assert.equal(callback.status,200,JSON.stringify(callback.body));
    return {id,provider,cents};
  };
  try {
    await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES ($1),($2)',[uid,other]);
    assert.equal(await next(),null);
    for (const plan of ['pro','mentor']) {
      const grant=await call(reviewerUsers,'POST','/api/admin-users',{action:'grant',uid,plan,days:30,reason:'Test complimentary access'});
      assert.equal(grant.status,200,JSON.stringify(grant.body));
      assert.equal(await next(otherAccount),null);
      const claims=(await Promise.all(Array.from({length:4},()=>next()))).filter(Boolean);
      assert.equal(claims.length,1);
      assert.equal(claims[0].kind,'grant');
      assert.equal(claims[0].plan,plan);
      assert.equal(Object.hasOwn(claims[0],'payment'),false);
      assert.equal((await pool.query('SELECT i.id FROM billing_invoices i JOIN report_checkouts o ON i.checkout_id=o.id WHERE o.user_id=$1',[uid])).rowCount,0);
    }
    for (const real of [false,true]) {
      const {id,provider,cents}=await heldCheckout();
      if(real)provider.actually_paid=provider.pay_amount;
      const review=await call(reviewerBilling,'POST','/api/billing/needs-review',{action:'credit',id});
      assert.equal(review.status,200,JSON.stringify(review.body));
      const status=await call(customer,'GET','/api/billing/status?id='+id);
      assert.equal(status.body.reviewCredited,true);
      assert.equal(await next(otherAccount),null);
      const claims=(await Promise.all(Array.from({length:4},()=>next()))).filter(Boolean);
      assert.equal(claims.length,1);
      assert.equal(claims[0].kind, real?'paid':'credited');
      assert.equal(Object.hasOwn(claims[0],'payment'),real);
      const invoices=await pool.query('SELECT id,transaction_id FROM billing_invoices WHERE checkout_id=$1',[id]);
      assert.equal(invoices.rowCount,real?1:0);
      const overview=await call(customer,'GET','/api/billing/overview');
      assert.equal(overview.status,200,JSON.stringify(overview.body));
      if(!real){
        assert.ok(overview.body.complimentaryAccess.some(grant=>grant.plan==='pro'&&grant.activeUntil===claims[0].activeUntil));
        assert.equal(overview.body.payments.some(row=>row.id===id),false);
        assert.equal(overview.body.paidCount.pro,0);
        assert.equal((await call(reviewerBilling,'POST','/api/billing/needs-review',{action:'credit',id})).status,404);
        // Simulate what older releases recorded; keep the row but never return it to either PDF endpoint.
        const legacy=await pool.query("INSERT INTO billing_invoices(checkout_id,transaction_id,amount_paise,details,currency) VALUES($1,$2,$3,'{}','USD') RETURNING id",[id,'manual-'+id,cents]);
        await pool.query("UPDATE report_checkouts SET payment_state='paid' WHERE id=$1",[id]);
        const receiptId=legacy.rows[0].id;
        assert.equal((await call(customer,'GET','/api/billing/invoice?id='+receiptId)).status,404);
        assert.equal((await call(reviewerUsers,'GET','/api/admin-users?receipt='+receiptId)).status,404);
        const reread=await call(customer,'GET','/api/billing/overview');
        assert.equal(reread.body.payments.some(row=>row.id===id),false);
        assert.equal(reread.body.invoices.some(row=>row.id===receiptId),false);
        assert.equal(reread.body.paidCount.pro,0);
      }
      if(real){
        assert.ok(overview.body.payments.some(row=>row.id===id&&row.payment_state==='paid'&&row.invoice_id));
        assert.equal(claims[0].payment.price_usd_cents,cents);
        assert.equal(claims[0].payment.transaction_id,'np-'+provider.payment_id);
        assert.equal((await call(otherAccount,'GET','/api/billing/invoice?id='+claims[0].payment.invoice_id)).status,404);
        assert.equal((await call(customer,'GET','/api/billing/invoice?id='+claims[0].payment.invoice_id)).status,200);
      }
    }
    const grant=await call(reviewerUsers,'POST','/api/admin-users',{action:'grant',uid,plan:'pro',days:30,reason:'Test revoked complimentary access'});
    assert.equal(grant.status,200,JSON.stringify(grant.body));
    const revoke=await call(reviewerUsers,'POST','/api/admin-users',{action:'end_pro',uid,reason:'Test stopping plan before login'});
    assert.equal(revoke.status,200,JSON.stringify(revoke.body));
    assert.equal(await next(),null);
  } finally {
    try {
      await pool.query('DELETE FROM mentor_entitlements WHERE user_id IN ($1,$2)',[uid,other]);
      await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid IN ($1,$2)',[uid,other]);
    } finally {
      await pool.end();
    }
  }
});

test('admin Mentor grants activate immediately and stack on the latest paid or gifted time', { skip: !url }, async () => {
  const pool = new pg.Pool({ connectionString: url, options: '-c timezone=UTC' });
  const uid = 'grant-stack-' + randomUUID();
  const now = new Date('2026-12-17T00:00:00Z');
  const proEnd = new Date('2027-01-10T00:00:00Z');
  const admin = { uid:'test-reviewer', admin:true, mfa:true, email_verified:true, email:reviewerEmail };
  const api = createAdminUsersApi(pool, { authenticate:async () => admin, auth:{}, now:() => now }).handler;
  const act = async (action, extra = {}) => {
    const result = await call(api, 'POST', '/api/admin-users', { action, uid, reason:'Test complimentary access', ...extra });
    assert.equal(result.status, 200, JSON.stringify(result.body));
  };
  try {
    await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [uid]);
    await pool.query("INSERT INTO report_subscriptions(user_id,plan,valid_until) VALUES($1,'pro',$2)", [uid,proEnd]);
    assert.equal((await activePlan(pool,uid,now)).plan, 'pro');
    await act('grant', { plan:'mentor', days:15 });
    let plan = await activePlan(pool,uid,now);
    assert.equal(plan.plan,'mentor');
    assert.deepEqual(plan.expiresAt,new Date('2027-01-25T00:00:00Z'));
    assert.deepEqual(plan.validUntil,proEnd);
    await act('grant', { plan:'mentor', days:5 });
    plan = await activePlan(pool,uid,now);
    assert.deepEqual(plan.expiresAt,new Date('2027-01-30T00:00:00Z'));
    const celebration = await pool.query('SELECT kind, active_until, checkout_id FROM plan_celebrations WHERE user_id=$1 ORDER BY id DESC LIMIT 1',[uid]);
    assert.deepEqual(celebration.rows,[{kind:'grant',active_until:plan.expiresAt,checkout_id:null}]);
    assert.equal((await pool.query('SELECT 1 FROM report_checkouts WHERE user_id=$1',[uid])).rowCount,0);
    const audit = await pool.query("SELECT detail FROM admin_audit_log WHERE target=$1 AND action='user_grant' ORDER BY id DESC LIMIT 1",[uid]);
    assert.equal(audit.rows[0].detail.activeUntil,plan.expiresAt.toISOString());
    await act('end_mentor');
    plan = await activePlan(pool,uid,now);
    assert.equal(plan.plan,'pro');
    assert.deepEqual(plan.expiresAt,proEnd);
    await act('end_pro');
    await act('grant', { plan:'mentor', days:5 });
    assert.deepEqual((await activePlan(pool,uid,now)).expiresAt,new Date('2026-12-22T00:00:00Z'));
  } finally {
    await pool.query('DELETE FROM mentor_entitlements WHERE user_id=$1',[uid]);
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=$1',[uid]);
    await pool.end();
  }
});
