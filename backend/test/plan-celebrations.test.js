const reviewerEmail = 'reviewer@example.test';
process.env.REVIEWER_EMAIL = reviewerEmail;
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createBillingApi } from '../src/report-billing.js';
import { createAdminUsersApi } from '../src/admin-users.js';

const env = { NOWPAYMENTS_API_KEY:'test-key' };
const reviewer = { uid:'operator', admin:true, mfa:true, email_verified:true, email:reviewerEmail };
const at = new Date('2026-12-12T00:00Z'), until = new Date('2027-01-12T00:00Z');

async function request(handler, url, data, method = 'POST') {
  const input = data === undefined ? [] : [Buffer.from(JSON.stringify(data))];
  const req = Readable.from(input);
  req.method=method; req.url=url; req.headers={'content-type':'application/json'};
  const out = { status:0, body:null };
  await handler(req, {
    writeHead(status) { out.status=status; },
    end(body) { out.body=body ? JSON.parse(body) : null; },
  });
  return out;
}

test('reviewer queues paid only when the provider confirms this order was paid in full', async () => {
  const checkout = { id:'checkout-1', user_id:'recipient', plan:'pro', months:1, method:'Crypto',
    provider_payment_id:'123', price_usd_cents:1111 };
  const payment = { payment_id:123, order_id:checkout.id, price_amount:11.11, price_currency:'usd',
    pay_amount:2, actually_paid:2, payment_status:'finished' };
  for (const [response, expected, lockedId] of [
    [payment, 'paid'],
    [{...payment, actually_paid:0}, 'credited'],
    [{...payment, actually_paid:1}, 'credited'],
    [{...payment, payment_status:'partially_paid'}, 'credited'],
    [{...payment, price_amount:0.01}, 'credited'],
    [{...payment, order_id:'some-other-checkout'}, 'credited'],
    [{...payment, payment_id:42}, 'credited'],
    [payment, 'credited', 'new-id-since-lookup'],
    [null, 'credited'],
  ]) {
    const writes = [];
    let began=false;
    const query = async (sql, args=[]) => {
      writes.push({sql, args});
      if (sql==='BEGIN') began=true;
      if (sql.includes('SELECT id,provider_payment_id')) return {rows:[checkout]};
      if (sql.includes('SELECT * FROM report_checkouts')) return {rows:[{...checkout,provider_payment_id:lockedId??checkout.provider_payment_id}]};
      if (sql.includes('make_interval(months')) return {rows:[{until}]};
      return {rows:[],rowCount:1};
    };
    const pool = {query,connect:async()=>({query,release(){}})};
    const fetcher = async () => {
      assert.equal(began,false);
      if (!response) throw new Error('provider unavailable');
      return {ok:true, status:200, text:async()=>JSON.stringify(response)};
    };
    const api = createBillingApi(pool,{authenticate:async()=>reviewer,env,fetcher,now:()=>at});
    assert.equal((await request(api.handler,'/api/billing/needs-review',{action:'credit',id:checkout.id})).status,200);
    const queue = writes.findIndex(x => x.sql.includes('INSERT INTO plan_celebrations'));
    assert.ok(queue>writes.findIndex(x=>x.sql==='BEGIN') && queue<writes.findIndex(x=>x.sql==='COMMIT'));
    assert.deepEqual(writes[queue].args, ['recipient','pro',expected,until,checkout.id]);
  }
});

test('a direct admin grant queues gift access transactionally and never creates an invoice', async () => {
  for (const plan of ['pro','mentor']) {
    const writes=[];
    const query=async (sql,args=[])=>{
      writes.push({sql,args});
      return {rows:[{active_until:until}],rowCount:1};
    };
    const pool={query,connect:async()=>({query,release(){}})};
    const api=createAdminUsersApi(pool,{authenticate:async()=>reviewer,auth:{},now:()=>at});
    assert.equal((await request(api.handler,'/api/admin-users',{action:'grant',uid:'recipient',plan,days:31,reason:'Complimentary access'})).status,200);
    assert.ok(!writes.some(x=>x.sql.includes('INSERT INTO billing_invoices')));
    const queue = writes.findIndex(x=>x.sql.includes('INSERT INTO plan_celebrations'));
    assert.ok(queue>writes.findIndex(x=>x.sql==='BEGIN') && queue<writes.findIndex(x=>x.sql==='COMMIT'));
    assert.deepEqual(writes[queue].args,['recipient',plan,'grant',until,null]);
  }
});

test('the claim route ignores a request-supplied uid and only returns paid receipt data when present', async () => {
  const args=[];
  const pool={query:async (sql,params)=>{
    args.push(params);assert.match(sql,/FROM plan_celebrations e/);
    return {rows:[{id:'14',kind:'grant',plan:'mentor',activeUntil:until,payment:null}]};
  }};
  const api=createBillingApi(pool,{authenticate:async()=>({uid:'self'}),now:()=>at});
  const out=await request(api.handler,'/api/billing/celebration',{uid:'victim'});
  assert.equal(out.status,200);
  assert.deepEqual(args,[['self',at]]);
  assert.deepEqual(out.body,{event:{id:'14',kind:'grant',plan:'mentor',activeUntil:until.toISOString()}});
  assert.equal((await request(api.handler,'/api/billing/celebration',undefined,'GET')).status,405);
});
