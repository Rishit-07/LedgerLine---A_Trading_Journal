// Real PostgreSQL. Use a disposable database; tests create and drop an isolated schema.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import pg from 'pg';
import { createMetaTraderApi } from '../src/metatrader.js';
import { createCalendarHandlers } from '../src/calendar.js';
import { limitClassFor } from '../src/guard.js';

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL || process.env.STREAK_TEST_DATABASE_URL;
const readMigration = name => readFile(new URL('../../database/' + name, import.meta.url), 'utf8');
const sha = value => createHash('sha256').update(value).digest('hex');
const testDate = '2026-12-05T12:00:00.000Z';
const advanced = (date, ms) => new Date(date.getTime() + ms);

test('anonymous MT5 pairing remains behind a strict HTTP edge limit', () => {
  assert.equal(limitClassFor('/api/metatrader/pair', 'POST'), 'strict');
  assert.equal(limitClassFor('/api/metatrader/ingest', 'POST'), 'costly');
});

async function call(api, operation, body, { uid, ip = '203.0.113.1', token, method = 'POST' } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const request = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]),
    { headers, uid, ip, method });
  let reply = { status: 0, body: null, headers: {} };
  await api[operation](request, {
    setHeader(name, value) { reply.headers[name] = value; },
    writeHead(status, headers) { reply = { ...reply, status, headers: { ...reply.headers, ...headers } }; },
    end(body) { reply.body = JSON.parse(body); },
  });
  return reply;
}

test('MT5 pairing, migration and rollback on real Postgres', { skip: !databaseUrl, timeout: 30_000 }, async t => {
  const schema = 'mt5_pair_test_' + randomUUID().replaceAll('-', '');
  const control = new pg.Pool({ connectionString: databaseUrl });
  const pool = new pg.Pool({ connectionString: databaseUrl, options: '-c search_path=' + schema + ',public', max: 8 });
  let clock = new Date(testDate);
  const options = {
    // Inject only the HTTP identity/peer; real SQL enforces plans, grace, limits and ownership.
    authenticate: async (request, response) => {
      if (request.uid) return { uid: request.uid };
      response.writeHead(401); response.end('{}');
    },
    address: request => request.ip,
    now: () => clock,
  };
  const api = createMetaTraderApi(pool, options);
  const issue = (uid, ip, name = 'MT5 demo terminal') => call(api, 'handler', { action: 'pair_code', name }, { uid, ip });
  const redeem = (code, ip = '203.0.113.3', instance = api) => call(instance, 'pair', { code }, { ip });
  const status = uid => call(api, 'handler', undefined, { uid, method: 'GET' });
  const legacy = (uid, label = 'MT4 existing', platform = 'mt4') => call(api, 'handler', { action: 'link', label, platform }, { uid });

  async function account(paid = true) {
    const uid = randomUUID();
    await pool.query('INSERT INTO ledgerline_accounts VALUES($1)', [uid]);
    await pool.query('INSERT INTO user_profile(user_id) VALUES($1)', [uid]);
    if (paid) await pool.query('INSERT INTO report_subscriptions VALUES($1,$2)', [uid, advanced(clock, 86400_000)]);
    return uid;
  }

  t.after(async () => {
    await pool.end();
    await control.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE').finally(() => control.end());
  });
  await control.query('CREATE SCHEMA ' + schema);
  await pool.query(`
    CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
    CREATE TABLE report_subscriptions(user_id text PRIMARY KEY,valid_until timestamptz);
    CREATE TABLE mentor_entitlements(user_id text PRIMARY KEY,active boolean,expires_at timestamptz);
    CREATE TABLE user_profile(user_id text PRIMARY KEY,markets text[] NOT NULL DEFAULT '{}',timezone text NOT NULL DEFAULT 'Asia/Kolkata');
    CREATE TABLE trades(
      id bigserial PRIMARY KEY,user_id text,opened_at timestamptz,closed_at timestamptz,
      market text,symbol text,side text,qty numeric,entry numeric,"exit" numeric,stop numeric,target numeric,
      fees numeric,r_multiple numeric,broker_ref text,setup text,
      CHECK ((closed_at IS NULL) = (r_multiple IS NULL))
    );
    CREATE TABLE trade_checks(user_id text,trade_id bigint,kept boolean);
    CREATE TABLE journal_entries(id bigserial,user_id text,trade_id bigint,date date,note text,mood text,tags text[],is_rest_day boolean);
  `);
  await pool.query(await readMigration('migrations/051_metatrader.sql'));
  let grandfatheredToken;
  await t.test('before migration the old API stays functional and pair fails closed', async () => {
    const uid = await account();
    const initial = await status(uid);
    assert.equal(initial.status, 200);
    assert.equal(initial.body.pairingAvailable, false);
    const legacyReply = await legacy(uid);
    grandfatheredToken = legacyReply.body.token;
    assert.match(grandfatheredToken, /^llmt_/);
    assert.equal((await call(api, 'ingest', { trades: [] }, { token: grandfatheredToken })).status, 200);
    assert.equal((await issue(uid)).body.reason, 'pairing_unavailable');
    assert.equal((await redeem('ZQQP62HX')).body.reason, 'pairing_unavailable');
  });
  await pool.query(await readMigration('migrations/082_mt5_pairing.sql'));

  const migrateUnscored = await readMigration('migrations/083_metatrader_unscored_trades.sql');
  const rollbackUnscored = await readMigration('rollback/083_metatrader_unscored_trades.sql');
  await t.test('unknown R migration applies and safely rolls back before any unscored trade exists', async () => {
    await pool.query(migrateUnscored);
    await pool.query(migrateUnscored);
    await pool.query(rollbackUnscored);
    await pool.query(migrateUnscored);
    const closed = 'INSERT INTO trades(closed_at, r_multiple, broker_ref) VALUES (now(),$1,$2)';
    await assert.rejects(pool.query(closed, [null,null]), {code:'23514'});
    await assert.rejects(pool.query(closed, [null,'non-meta-broker']), {code:'23514'});
    await assert.rejects(pool.query('INSERT INTO trades(r_multiple) VALUES (1)'), {code:'23514'});
  });

  await t.test('report imports a closed no-stop trade with unknown R and no time zone required', async () => {
    const uid = await account();
    const csv = 'Time,Position,Symbol,Type,Volume,Price,S/L,T/P,Time,Price,Profit\n2026.11.02 10:00,58,EURUSD,buy,1,1.10,0,0,2026.11.02 11:00,1.11,100';
    const result = await call(api,'handler',{action:'import',confirmOwnership:true,text:csv},{uid});
    assert.equal(result.status,200);
    assert.equal(result.body.imported,1);
    assert.equal(result.body.withoutR,1);
    assert.equal(result.body.skippedCount,0);
    assert.equal(result.body.brokerDetailsAvailable,false);
    const {rows:[row]} = await pool.query('SELECT closed_at,stop,r_multiple FROM trades WHERE user_id=$1',[uid]);
    assert.ok(row.closed_at);
    assert.equal(row.stop,null);
    assert.equal(row.r_multiple,null);
    await assert.rejects(pool.query(rollbackUnscored),{code:'23514'});
    assert.equal((await pool.query('SELECT count(*)::int n FROM trades WHERE user_id=$1',[uid])).rows[0].n,1);
  });

  await t.test('broker data backfills existing matching trades without duplicating them or changing R', async () => {
    const uid=await account();
    const csv='Currency,USD\nTime,Position,Symbol,Type,Volume,Price,S/L,T/P,Time,Price,Commission,Swap,Fee,Tax,Profit\n2026.11.02 10:00,79,EURUSD,buy,1,1.10,0,0,2026.11.02 11:00,1.11,-2,0.75,0,-1,112.34';
    assert.equal((await call(api,'handler',{action:'import',confirmOwnership:true,text:csv},{uid})).body.imported,1);
    const migrate=await readMigration('migrations/084_metatrader_broker_details.sql');
    const rollback=await readMigration('rollback/084_metatrader_broker_details.sql');
    await pool.query(migrate);
    await pool.query(rollback);
    await pool.query(migrate);
    await pool.query(migrate);
    const retry=(await call(api,'handler',{action:'import',confirmOwnership:true,text:csv},{uid})).body;
    assert.equal(retry.brokerDetailsAvailable,true);
    assert.equal(retry.enriched,1);
    assert.equal(retry.duplicates,1);
    assert.equal(retry.imported,0);
    const again=await call(api,'handler',{action:'import',confirmOwnership:true,text:csv.replace('112.34','333.33')},{uid});
    assert.equal(again.body.enriched,0);
    const {rows}=await pool.query('SELECT r_multiple,broker_details FROM trades WHERE user_id=$1',[uid]);
    assert.deepEqual(rows,[{r_multiple:null,broker_details:{currency:'USD',profit:112.34,commission:-2,swap:0.75,fee:0,tax:-1}}]);
    const other=await account();
    const fresh=await call(api,'handler',{action:'import',confirmOwnership:true,text:csv.replace('Currency,USD','Currency,EUR')},{uid:other});
    assert.equal(fresh.body.imported,1);
    assert.equal((await pool.query('SELECT broker_details FROM trades WHERE user_id=$1',[other])).rows[0].broker_details.currency,'EUR');
    await assert.rejects(pool.query(rollback), /Broker details would be lost/);
  });

  await t.test('a named report reconciles its exact old import and matches live by account and ticket', async () => {
    const uid=await account();
    const line='2026.11.29 07:00,978,EURUSD,buy,1,1.10,1.09,0,2026.11.29 08:10,1.11,-2,0,110';
    const csv='Time,Position,Symbol,Type,Volume,Price,S/L,T/P,Time,Price,Commission,Swap,Profit\n'+line;
    const named='Account:,5012345 (USD)\n'+csv;
    const report = text => call(api,'handler',{action:'import',confirmOwnership:true,text},{uid});
    assert.equal((await report(csv)).body.imported,1);
    const before=(await pool.query('SELECT id,broker_ref FROM trades WHERE user_id=$1',[uid])).rows[0];
    assert.equal(before.broker_ref,'mt:x:978');
    const upload=(await report(named)).body;
    assert.equal(upload.imported,0);
    assert.equal(upload.duplicates,1);
    const after=(await pool.query('SELECT id,broker_ref FROM trades WHERE user_id=$1',[uid])).rows;
    assert.deepEqual(after,[{id:before.id,broker_ref:'mt:5012345:978'}]);
    const token=(await legacy(uid,'Demo MT5','mt5')).body.token;
    const sent=await call(api,'ingest',{account:'5012345',trades:[{
      ticket:'978',symbol:'EURUSD',type:'buy',volume:1,open_time:Date.parse('2026-11-29T07:00:00Z')/1000,
      close_time:Date.parse('2026-11-29T08:10:00Z')/1000,open_price:1.1,close_price:1.11,sl:1.09,
    }]},{token});
    assert.equal(sent.body.duplicates,1);
    assert.equal(sent.body.imported,0);
    assert.equal((await report(named.replace('5012345','6012345'))).body.imported,1);
  });

  await t.test('calendar day uses the chosen trading timezone and returns private broker amounts', async () => {
    const uid=await account();
    await pool.query("UPDATE user_profile SET timezone='America/Los_Angeles' WHERE user_id=$1",[uid]);
    await pool.query(`INSERT INTO trades(user_id,opened_at,closed_at,r_multiple,broker_details)
      VALUES($1,'2026-11-30T02:00:00Z','2026-11-30T09:00:00Z',1,'{"profit":110,"currency":"USD"}')`,[uid]);
    await pool.query(`INSERT INTO trades(user_id,opened_at,closed_at,r_multiple)
      VALUES($1,'2026-11-30T04:00:00Z','2026-11-30T06:00:00Z',1)`,[await account()]);
    const calendar=createCalendarHandlers(pool,async()=>({uid}),{now:()=>new Date(testDate)});
    const readDay=async date=>{
      let status,body;
      await calendar.day({url:'/api/calendar/day?date='+date},{writeHead(code){status=code;},end(json){body=JSON.parse(json);}});
      assert.equal(status,200);return body;
    };
    const open=await readDay('2026-11-29');
    assert.equal(open.timezone,'America/Los_Angeles');
    assert.equal(open.trades.length,1);
    assert.equal(open.trades[0].closedOnDay,false);
    const close=await readDay('2026-11-30');
    assert.equal(close.trades.length,1);
    assert.equal(close.trades[0].closedOnDay,true);
    assert.deepEqual(close.trades[0].brokerDetails,{profit:110,currency:'USD'});
  });

  await t.test('complete statement import saves only its own net for the signed-in user', async () => {
    const uid=await account(), other=await account();
    const send= text => call(api,'handler',{action:'import',confirmOwnership:true,text},{uid});
    const header='Currency,USD\nTime,Position,Symbol,Type,Volume,Price,S/L,T/P,Time,Price,Commission,Swap,Profit\n';
    const row='2026.11.02 10:00,79,EURUSD,buy,1,1.10,1.09,0,2026.11.02 11:00,1.11,-2,0,112.34';
    const file=header+row+'\nResults\nTotal Net Profit:,110.34';
    const original=await send(file);
    assert.equal(original.body.imported,1);
    assert.equal(original.body.statementSaved,false);
    const migration=await readMigration('migrations/085_metatrader_statement_net.sql');
    const rollback=await readMigration('rollback/085_metatrader_statement_net.sql');
    await pool.query(migration);
    await pool.query(rollback);
    await pool.query(migration);
    await pool.query(migration);
    const replay=await send(file);
    assert.equal(replay.body.imported,0);
    assert.equal(replay.body.duplicates,1);
    assert.equal(replay.body.statementSaved,true);
    const latest=async id=>(await pool.query('SELECT mt_statement_net FROM user_profile WHERE user_id=$1',[id])).rows[0].mt_statement_net;
    assert.deepEqual(await latest(uid),{currency:'USD',netProfit:110.34,importedAt:clock.toISOString(),accountLogins:['unknown']});
    assert.equal(await latest(other),null);
    await assert.rejects(pool.query(rollback), /statement data would be lost/);
    const partial=header+row+'\n'+row.replace('11:00','unreadable')+'\nResults\nTotal Net Profit:,999.00';
    assert.equal((await send(partial)).body.statementSaved,false);
    assert.equal((await latest(uid)).netProfit,110.34);
    assert.equal((await send(header+row)).body.statementSaved,false);
    assert.equal(await latest(uid),null,'a complete file with no net must not keep a different statement active');
  });

  let pairedToken;
  await t.test('auth issue, replacement, one-time redeem, heartbeat, first real saved trade and revoke', async () => {
    assert.equal((await issue(undefined)).status, 401);
    const uid = await account();
    const a = await issue(uid);
    const b = await issue(uid);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(a.body.pairingId, b.body.pairingId);
    assert.match(b.body.code, /^[A-HJ-NP-Z2-9]{8}$/);
    assert.equal(b.body.expiresAt, advanced(clock, 600_000).toISOString());
    const { rows: [pending] } = await pool.query('SELECT * FROM mt5_pairing_codes WHERE user_id=$1', [uid]);
    assert.match(pending.code_hash, /^[a-f0-9]{64}$/);
    assert.notEqual(pending.code_hash, b.body.code);
    assert.equal((await redeem(a.body.code)).body.reason, 'invalid_pairing_code');
    assert.equal((await status(uid)).body.pairingAvailable, true);
    assert.deepEqual((await status(uid)).body.links, []);

    const typed = b.body.code.toLowerCase().replace(/^(.{4})/, '$1-');
    const pair = await redeem(typed);
    assert.equal(pair.status, 200);
    assert.equal(pair.headers['Cache-Control'], 'no-store');
    pairedToken = pair.body.token;
    assert.match(pairedToken, /^llmt_[A-Za-z0-9_-]{43}$/);
    assert.equal((await redeem(typed)).body.reason, 'invalid_pairing_code');
    const { rows: [stored] } = await pool.query('SELECT token_hash FROM mt_links WHERE id=$1', [b.body.pairingId]);
    assert.equal(stored.token_hash, sha(pairedToken));

    const view = async () => (await status(uid)).body.links[0];
    const attached = await view();
    assert.deepEqual(attached, {
      id: b.body.pairingId, label: 'MT5 demo terminal', platform: 'mt5', createdAt: clock.toISOString(),
      lastSeenAt: null, pairedAt: clock.toISOString(), firstTradeImportedAt: null,
    });
    assert.equal((await call(api, 'ingest', { trades: [] }, { token: pairedToken })).status, 200);
    assert.equal((await view()).lastSeenAt, clock.toISOString());
    assert.equal((await view()).firstTradeImportedAt, null);

    clock = advanced(clock, 5000);
    const trade = { ticket: '9', symbol: 'EURUSD', type: 'buy', volume: 1, open_time: 1796472000,
      close_time: 1796472050, open_price: 1.02, close_price: 1.03, sl: 0, tp: 0, commission: -1, swap: 0, profit: 12.85, fee: -0.15 };
    const report = await call(api, 'ingest', { account: 42, currency: 'USD', trades: [trade] }, { token: pairedToken });
    assert.equal(report.status, 200);
    assert.equal(report.body.imported, 1);
    assert.equal(report.body.withoutR, 1);
    assert.deepEqual((await pool.query('SELECT broker_details FROM trades WHERE user_id=$1',[uid])).rows[0].broker_details,
      {currency:'USD',profit:12.85,commission:-1,swap:0,fee:-0.15});
    const first = (await view()).firstTradeImportedAt;
    assert.equal(first, clock.toISOString());
    clock = advanced(clock, 1000);
    assert.equal((await call(api, 'ingest', { account: 42, trades: [trade] }, { token: pairedToken })).body.duplicates, 1);
    assert.equal((await view()).firstTradeImportedAt, first);
    assert.equal((await call(api, 'handler', { action: 'revoke', id: attached.id }, { uid })).status, 200);
    assert.equal((await call(api, 'ingest', { trades: [] }, { token: pairedToken })).status, 401);
  });
  await t.test('wrong, expired and used codes cannot be distinguished or redeemed', async () => {
    const uid = await account();
    const issued = await issue(uid);
    const wrong = (issued.body.code.startsWith('A') ? 'B' : 'A') + issued.body.code.slice(1);
    const invalid = await redeem(wrong, '203.0.113.10');
    assert.equal(invalid.status, 400);
    clock = advanced(clock, 600_000);
    const expired = await redeem(issued.body.code, '203.0.113.10');
    assert.deepEqual(expired, invalid);
  });
  await t.test('rate limits per account across different IPs and per IP across API instances', async () => {
    const uid = await account();
    for (let i = 1; i <= 5; i++) assert.equal((await issue(uid, '198.51.100.' + i)).status, 200);
    const blocked = await issue(uid, '192.0.2.61');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.reason, 'rate_limit');
    assert.equal(blocked.headers['Retry-After'], '600');
    const other = createMetaTraderApi(pool, options);
    for (let i = 0; i < 20; i++) assert.equal((await redeem('invalid!', '192.0.2.101', i % 2 ? other : api)).status, 400);
    const blockedIp = await redeem('invalid!', '192.0.2.101', other);
    assert.equal(blockedIp.status, 429);
    assert.equal(blockedIp.headers['Retry-After'], '600');
    assert.equal((await redeem('invalid!', '192.0.2.102')).status, 400);
    clock = advanced(clock, 600_000);
    assert.equal((await issue(uid, '192.0.2.61')).status, 200);
    assert.equal((await redeem('invalid!', '192.0.2.101', other)).status, 400);
  });
  await t.test('pending code uses one shared slot; concurrent redeem works exactly once', async () => {
    const uid = await account();
    assert.equal((await legacy(uid)).status, 200);
    assert.equal((await legacy(uid, 'Old MT5', 'mt5')).status, 200);
    const issued = await issue(uid, '192.0.2.63');
    assert.equal(issued.status, 200);
    assert.equal((await legacy(uid)).body.reason, 'connection_limit');
    const replies = await Promise.all([redeem(issued.body.code, '192.0.2.104'), redeem(issued.body.code, '192.0.2.105'), legacy(uid)]);
    assert.deepEqual(replies.map(r => r.status).sort(), [200, 400, 409]);
    const links = (await status(uid)).body.links;
    assert.equal(links.length, 3);
    assert.equal((await issue(uid, '192.0.2.63')).body.reason, 'connection_limit');
  });
  await t.test('plan and grace enforced when issuing, redeeming and ingesting', async () => {
    const free = await account(false);
    assert.equal((await issue(free)).body.reason, 'needs_plan');
    const uid = await account(false);
    // Paid until yesterday: still in the same three-day grace as legacy ingest.
    await pool.query('INSERT INTO report_subscriptions VALUES($1,$2)', [uid, advanced(clock, -86400_000)]);
    const code = await issue(uid);
    assert.equal(code.status, 200);
    await pool.query('UPDATE report_subscriptions SET valid_until=$2 WHERE user_id=$1', [uid, advanced(clock, -4 * 86400_000)]);
    assert.equal((await redeem(code.body.code, '192.0.2.106')).body.reason, 'needs_plan');
    await pool.query('INSERT INTO mentor_entitlements VALUES($1,true,NULL)', [uid]);
    const pair = await redeem(code.body.code, '192.0.2.106');
    assert.equal(pair.status, 200);
    await pool.query('UPDATE mentor_entitlements SET active=false WHERE user_id=$1', [uid]);
    assert.equal((await call(api, 'ingest', { trades: [] }, { token: pair.body.token })).body.reason, 'needs_plan');
  });
  await t.test('rollback keeps minted and old tokens and removes pairing-only schema', async () => {
    const uid = await account();
    const issued = await issue(uid);
    const pair = await redeem(issued.body.code, '192.0.2.107');
    await pool.query(await readMigration('rollback/082_mt5_pairing.sql'));
    assert.equal((await status(uid)).body.pairingAvailable, false);
    for (const token of [grandfatheredToken, pair.body.token]) {
      assert.equal((await call(api, 'ingest', { trades: [] }, { token })).status, 200);
    }
    assert.equal((await issue(uid)).body.reason, 'pairing_unavailable');
  });
});
