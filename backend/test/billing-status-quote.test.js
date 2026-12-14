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

test('billing overview returns only the authenticated recipient’s complimentary access history', async () => {
  const grantedAt='2026-12-12T19:00:00.000Z', activeUntil='2027-01-11T19:00:00.000Z';
  const auditQueries=[];
  const pool={query:async(sql,args)=>{
    if(sql.includes(' AS mt_import'))return {rows:[{}],rowCount:1};
    if(!sql.includes('FROM admin_audit_log'))return {rows:[],rowCount:0};
    auditQueries.push(args);
    assert.match(sql,/WHERE target=\$1 AND action='user_grant'/);
    assert.match(sql,/WHERE c.user_id=\$1 AND a.action='billing_review_credit'/);
    assert.match(sql,/ORDER BY "grantedAt" DESC, audit_id DESC LIMIT 100/);
    assert.doesNotMatch(sql,/actor_id|reason\b/);
    return {rows:args[0]==='recipient'?[
      {plan:'mentor',grantedAt,activeUntil,actor_id:'admin',detail:{reason:'private'}},
      {plan:'pro',grantedAt,activeUntil:null},
    ]:[]};
  }};
  const {handler}=createBillingApi(pool,{
    authenticate:async (req,res)=>{
      if(req.uid) return {uid:req.uid,email:'fixture@example.org'};
      res.writeHead(401);res.end('{}');return null;
    },
    now:()=>new Date(grantedAt),
  });
  async function request(uid) {
    const reply={};
    await handler({uid,method:'GET',url:'/api/billing/overview?uid=recipient'},{
      writeHead(code){reply.status=code;},end(data){reply.body=JSON.parse(data);},
    });
    return reply;
  }
  const owner=await request('recipient');
  assert.equal(owner.status,200);
  assert.deepEqual(owner.body.complimentaryAccess,[
    {plan:'mentor',grantedAt,activeUntil},
    {plan:'pro',grantedAt,activeUntil:null},
  ]);
  assert.deepEqual(owner.body.payments,[]);
  assert.deepEqual(owner.body.invoices,[]);
  assert.deepEqual((await request('other')).body.complimentaryAccess,[]);
  assert.equal((await request(null)).status,401);
  assert.deepEqual(auditQueries,[['recipient'],['other']]);
});
