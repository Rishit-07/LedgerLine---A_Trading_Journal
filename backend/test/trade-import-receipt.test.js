import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { createTradeHandler } from '../src/dashboard.js';

test('native import receipt separates new rows from idempotent replays and preserves the ordinary response', async()=>{
  const time = new Date('2026-12-08T12:00:00Z');
  const existing = new Map();
  const queries = [];
  const handler=createTradeHandler({recomputeStreak:async(uid,mutate)=>{
    let key;
    const result=await mutate({query:async(sql,args)=>{
      queries.push(args[0]);
      if(sql.includes('SELECT opened_at AS "openedAt" FROM trades')){
        key=args[0]+':'+args[1];
        return {rows:existing.has(key)?[{openedAt:existing.get(key)}]:[]};
      }
      assert.match(sql,/INSERT INTO trades/);
      existing.set(key,time.toISOString());
      return {rows:[{opened_at:time.toISOString()}]};
    }},null,time);
    return {result,streak:{}};
  }},async request=>({uid:request.uid}));
  const row={requestId:randomUUID(),occurredAt:time.toISOString(),symbol:'EURUSD',side:'long',market:'forex',result:1,stop:null,target:null,kept:[]};
  async function call(uid,body){
    let status,out;
    const request=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{uid,method:'POST',headers:{'content-type':'application/json'}});
    await handler(request,{writeHead:n=>{status=n;},end:s=>{out=JSON.parse(s);}});
    assert.equal(status,200,JSON.stringify(out));
    return out;
  }
  assert.equal((await call('one',{...row,importReceipt:true})).created,true);
  assert.equal((await call('one',{...row,importReceipt:true})).created,false);
  assert.equal((await call('two',{...row,importReceipt:true})).created,true);
  assert.deepEqual(await call('one',row),{saved:true,openedAt:time.toISOString(),streak:{}});
  assert.equal(existing.size,2);
  assert.deepEqual(queries,['one','one','one','two','two','one']);
});
