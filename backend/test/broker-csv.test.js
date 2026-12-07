import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Readable} from 'node:stream';
import pg from 'pg';
import {createBrokerCsvHandler,validateBrokerCsv} from '../src/broker-csv.js';

const data=(id='100',overrides={})=>({id,symbol:'ES',market:'futures',side:'long',openedAt:'2024-04-05T13:30:00.000Z',
 closedAt:'2024-04-06T13:30:00.000Z',amount:'-26.05000000',currency:'USD',...overrides});
const batch=(...trades)=>({account:'Firm One - Simulation',trades});
const fixed=Date.parse('2026-01-01T00:00:00Z');

test('closed CSV validation is strict and source key is stable across alias case and harmless whitespace',()=>{
 const [base]=validateBrokerCsv(batch(data()),fixed);
 const [same]=validateBrokerCsv({...batch(data()),account:'  FIRM One   - Simulation '},fixed);
 const [other]=validateBrokerCsv({...batch(data()),account:'Firm One - Funded'},fixed);
 assert.equal(base.key,same.key);assert.notEqual(base.key,other.key);
 assert.equal(base.amount,'-26.05');
 assert.equal(validateBrokerCsv(batch(data('small',{amount:'0.00000001'})),fixed)[0].amount,'0.00000001');
 assert.throws(()=>validateBrokerCsv(batch(data(),data()),fixed),/appears twice/);
 assert.throws(()=>validateBrokerCsv(batch(data('id',{amount:'-$26.05'})),fixed),/net cash/);
 assert.throws(()=>validateBrokerCsv(batch(data('id',{closedAt:'2024-02-30T13:30:00.000Z'})),fixed),/close times/);
});

test('preview has no writes and broker imports are atomic, idempotent, and owner-scoped', {
 skip:process.env.RUN_LOCAL_ENCRYPTION_DB_TEST!=='1',
},async()=>{
 const connectionString=process.env.BROKER_CSV_TEST_URL??'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test';
 assert.match(connectionString,/^postgresql:\/\/[^/]+@127\.0\.0\.1:\d+\/ledgerline_encryption_test$/,'Tests only use a loopback disposable DB.');
 const pgPool=new pg.Pool({connectionString});
 const schema='broker_csv_'+randomUUID().replaceAll('-','');
 const setup=await pgPool.connect();
 const pool={
  query:(...params)=>setup.query(...params),
  connect:async()=>({query:(...params)=>setup.query(...params),release(){}}),
 };
 try{
  await setup.query('CREATE SCHEMA '+schema);
  await setup.query('SET search_path TO '+schema);
  await setup.query(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
    INSERT INTO ledgerline_accounts VALUES('a'),('b');
    CREATE TABLE trades(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,user_id text REFERENCES ledgerline_accounts,
    client_request_id uuid,broker_ref text,r_multiple numeric,symbol text,market text,side text,opened_at timestamptz,closed_at timestamptz,
    UNIQUE(user_id,client_request_id), CONSTRAINT trades_result_or_mt_import CHECK (TRUE));
  `);
  await setup.query(await readFile(new URL('../../database/migrations/088_manual_trade_cash.sql',import.meta.url),'utf8'));
  await setup.query(`INSERT INTO trades(user_id,symbol,market,side,opened_at,closed_at,r_multiple,broker_ref)
    VALUES ('a','ES','futures','long','2023-01-01','2023-01-02',1,'mt:123:456')`);
  const handler=createBrokerCsvHandler(pool,async (request,response)=>{
   if(request.uid)return {uid:request.uid};
   response.writeHead(401);response.end('{}');
  },{clock:()=>fixed});
  const call=async(uid,body)=>{
   const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{uid,headers:{'content-type':'application/json'}});
   let status,result;
   await handler(req,{writeHead(code){status=code;},end(payload){result=JSON.parse(payload);}});
   return {status,result};
  };
  const count=async()=>(await setup.query('SELECT count(*)::int AS n FROM trades')).rows[0].n;
  const input=batch(data());
  assert.equal((await call(null,{action:'preview',...input})).status,401);
  assert.deepEqual((await call('a',{action:'preview',...input})).result,{newCount:1,duplicateCount:0});
  assert.equal(await count(),1);
  assert.equal((await call('a',{...input,action:'import'})).status,400);
  const write=(user,payload)=>call(user,{...payload,action:'import',confirm:true,userId:'b'});
  assert.equal((await write('a',batch(data(),data('bad',{currency:'xxx'})))).status,400);
  assert.equal(await count(),1);
  assert.deepEqual((await write('a',input)).result,{saved:1,duplicates:0});
  assert.deepEqual((await write('a',input)).result,{saved:0,duplicates:1});
  assert.equal((await write('a',batch(data('new'),data('100',{amount:'55.50'})))).status,409);
  assert.equal(await count(),2);
  assert.deepEqual((await write('b',input)).result,{saved:1,duplicates:0});
  assert.deepEqual((await write('a',{...input,account:'Firm One - Another'})).result,{saved:1,duplicates:0});
  const rows=(await setup.query("SELECT user_id,r_multiple,broker_ref,manual_cash FROM trades ORDER BY id")).rows;
  assert.equal(rows[0].broker_ref,'mt:123:456');assert.equal(rows[0].r_multiple,'1');
  assert.deepEqual(rows.slice(1).map(r=>[r.user_id,r.r_multiple,r.manual_cash]),[
   ['a',null,{amount:-26.05,currency:'USD'}],['b',null,{amount:-26.05,currency:'USD'}],['a',null,{amount:-26.05,currency:'USD'}],
  ]);
 }finally{
  await setup.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE');setup.release();await pgPool.end();
 }
});
