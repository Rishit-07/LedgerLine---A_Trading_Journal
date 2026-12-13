import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviderBudget } from '../src/provider-budget.js';
import { complete } from '../src/coach.js';

test('simultaneous claims consume available slots and cannot spill into another service', async () => {
  const claim = createProviderBudget({env:{PROVIDER_BUDGET_OPENAI_MINUTE:'2'}, now:()=>0});
  const claims = await Promise.allSettled(Array.from({length:8},()=>claim('OPENAI')));
  assert.equal(claims.filter(c=>c.status==='fulfilled').length, 2);
  assert.ok(claims.filter(c=>c.status==='rejected').every(c=>c.reason.status===429));
  await claim('GEOAPIFY');
});

test('daily controls persist across minute windows and reset at UTC midnight', async () => {
  const day = 86_400_000;
  let time = day-120_000;
  const claim = createProviderBudget({env:{PROVIDER_BUDGET_GEOAPIFY_MINUTE:'1',PROVIDER_BUDGET_GEOAPIFY_DAY:'2'},now:()=>time});
  await claim('GEOAPIFY');
  await assert.rejects(claim('GEOAPIFY'), {status:429});
  time+=60_000;
  await claim('GEOAPIFY');
  await assert.rejects(claim('GEOAPIFY'), {status:429});
  time=day;
  await claim('GEOAPIFY');
});

test('kill switch, invalid configuration and missing required store block requests', async () => {
  for (const value of ['0','unlimited']) {
    const claim=createProviderBudget({env:{PROVIDER_BUDGET_OPENAI_DAY:value}});
    await assert.rejects(claim('OPENAI'), {status:429});
  }
  for (const env of [{PROVIDER_BUDGET_REQUIRE_SHARED:'true'},{UPSTASH_REDIS_REST_URL:'https://redis.invalid'}]) {
    const claim=createProviderBudget({env});
    await assert.rejects(claim('OPENAI'), {status:503});
  }
});

test('shared mode reserves both windows atomically and does not fall back after a store outage', async () => {
  const env={UPSTASH_REDIS_REST_URL:'https://redis.invalid/',UPSTASH_REDIS_REST_TOKEN:'synthetic-token'};
  const decisions=[{result:1},{result:0},{error:'unavailable'}];
  const claim=createProviderBudget({env,now:()=>60_000,fetcher:async(url,init)=>{
    assert.equal(url,'https://redis.invalid');
    const [method, script, keyCount, m, d, min, max]=JSON.parse(init.body);
    assert.equal(method,'EVAL'); assert.equal(keyCount,2);
    assert.match(script,/return 0/);
    assert.deepEqual([m,d,min,max],['provider-budget:{ledgerline:GEOAPIFY}:m:1','provider-budget:{ledgerline:GEOAPIFY}:d:0',35,800]);
    return {ok:true,json:async()=>decisions.shift()};
  }});
  await claim('GEOAPIFY');
  await assert.rejects(claim('GEOAPIFY'), {status:429});
  await assert.rejects(claim('GEOAPIFY'), {status:503});
});

test('Coach budget exhaustion prevents the outbound request', async () => {
  const key = 'PROVIDER_BUDGET_OPENAI_DAY';
  const previous = process.env[key];
  process.env[key]='0';
  try {
    await assert.rejects(complete({provider:'OpenAI',model:'synthetic',key:'unused'},'fixture',[],()=>{
      assert.fail('Must not call the provider when disabled');
    }), {code:'provider_budget_exhausted'});
  } finally {
    if(previous==null)delete process.env[key];else process.env[key]=previous;
  }
});
