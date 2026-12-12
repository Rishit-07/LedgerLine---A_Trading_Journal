import test from 'node:test';
import assert from 'node:assert/strict';
import { createBillingApi } from '../src/report-billing.js';

test('only the order owner gets the authoritative USD total when reopening checkout', async () => {
  const id='order-123';
  const record={
    id,plan:'pro',months:3,price_usd_cents:2333,hosted_url:'https://nowpayments.io/fixture',
    payment_state:'waiting',expires_at:'2026-12-09T09:30:00Z',created_at:'2026-12-09T09:12:00Z',
    provider_payment_id:null,confirmed:false,reviewCredited:false,
  };
  const pool={ query:async(sql,params)=>{
    assert.match(sql,/price_usd_cents/);
    assert.match(sql,/WHERE c\.id::text=\$1 AND c\.user_id=\$2/);
    assert.equal(params[0],id);
    return {rows:params[1]==='owner'?[record]:[]};
  }};
  const { handler }=createBillingApi(pool,{
    authenticate:async req=>({uid:req.uid}),
    now:()=>new Date('2026-12-09T09:15:00Z'),
  });
  async function status(uid) {
    const reply={};
    await handler({uid,method:'GET',url:'/api/billing/status?id='+id},{
      writeHead(code){reply.status=code;},end(data){reply.body=JSON.parse(data);},
    });
    return reply;
  }
  const own=await status('owner');
  assert.equal(own.status,200);
  assert.equal(own.body.price_usd_cents,2333);
  assert.equal('provider_payment_id' in own.body,false);
  assert.equal(own.body.reviewCredited,false);
  const other=await status('other');
  assert.equal(other.status,404);
  assert.equal('price_usd_cents' in other.body,false);
});
