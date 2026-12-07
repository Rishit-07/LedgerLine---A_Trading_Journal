// Real PostgreSQL in an isolated schema: accounts, batches, ownership check, undo, connection lock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import pg from 'pg';
import { createMetaTraderApi } from '../src/metatrader.js';

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL || process.env.STREAK_TEST_DATABASE_URL;
const migration = name => readFile(new URL('../../database/' + name, import.meta.url), 'utf8');
const head = '<tr><th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th><th>Price</th><th>S / L</th><th>T / P</th><th>Time</th><th>Price</th><th>Commission</th><th>Swap</th><th>Profit</th></tr>';
const row = (pos, day) => `<tr><td>2026.11.${day} 09:15:00</td><td>${pos}</td><td>EURUSD</td><td>buy</td><td>0.10</td><td>1.1000</td><td>1.0950</td><td>1.1100</td><td>2026.11.${day} 11:00:00</td><td>1.1100</td><td>0</td><td>0</td><td>100</td></tr>`;
const report = (login, rows) => `<html><body>Account: ${login} (USD)<table>${head}${rows.map(([p, d]) => row(p, d)).join('')}</table></body></html>`;

async function call(api, op, body, { uid, token, method = 'POST' } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = 'Bearer ' + token;
  const request = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { headers, uid, ip: '203.0.113.9', method });
  let reply = { status: 0, body: null };
  await api[op](request, { setHeader() {}, writeHead(s) { reply.status = s; }, end(b) { reply.body = JSON.parse(b); } });
  return reply;
}

test('accounts, batches, ownership check and undo on real Postgres', { skip: !databaseUrl, timeout: 60_000 }, async t => {
  const schema = 'mt_acct_test_' + randomUUID().replaceAll('-', '');
  const control = new pg.Pool({ connectionString: databaseUrl });
  const pool = new pg.Pool({ connectionString: databaseUrl, options: '-c search_path=' + schema + ',public', max: 6 });
  t.after(async () => { await pool.end(); await control.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE').finally(() => control.end()); });
  await control.query('CREATE SCHEMA ' + schema);
  await pool.query(`
    CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
    CREATE TABLE report_subscriptions(user_id text PRIMARY KEY,valid_until timestamptz);
    CREATE TABLE mentor_entitlements(user_id text PRIMARY KEY,active boolean,expires_at timestamptz);
    CREATE TABLE user_profile(user_id text PRIMARY KEY,markets text[] NOT NULL DEFAULT '{}',timezone text NOT NULL DEFAULT 'Asia/Kolkata');
    CREATE TABLE trades(id bigserial PRIMARY KEY,user_id text,opened_at timestamptz,closed_at timestamptz,market text,symbol text,side text,qty numeric,
      entry numeric,"exit" numeric,stop numeric,target numeric,fees numeric,r_multiple numeric,broker_ref text,setup text,
      UNIQUE (user_id,id),CHECK ((closed_at IS NULL) = (r_multiple IS NULL)));
    CREATE TABLE journal_entries(id bigserial,user_id text,trade_id bigint,date date,note text,FOREIGN KEY (user_id,trade_id) REFERENCES trades(user_id,id) ON DELETE CASCADE);`);
  await pool.query(await migration('migrations/051_metatrader.sql'));
  await pool.query(await migration('migrations/086_broker_accounts_batches.sql'));
  await pool.query(await migration('migrations/085_metatrader_statement_net.sql'));
  const api = createMetaTraderApi(pool, { authenticate: async r => ({ uid: r.uid }), now: () => new Date('2026-12-05T12:00:00Z') });
  const uid = randomUUID();
  await pool.query('INSERT INTO ledgerline_accounts VALUES($1)', [uid]);
  await pool.query('INSERT INTO user_profile(user_id) VALUES($1)', [uid]);
  await pool.query('INSERT INTO report_subscriptions VALUES($1,$2)', [uid, new Date('2027-01-01')]);
  const h = (body, extra) => call(api, 'handler', body, { uid, ...extra });
  const count = async (sql, p = [uid]) => Number((await pool.query(sql, p)).rows[0].n);

  await t.test('saving needs the ownership tick; the check says whose file it is', async () => {
    const text = report('541479343', [['9001', '02'], ['9002', '03']]);
    assert.equal((await h({ action: 'import', text })).status, 400);
    assert.equal(await count('SELECT count(*) n FROM trades WHERE user_id=$1'), 0);
    const check = (await h({ action: 'import_check', text })).body;
    assert.equal(check.account.login, '541479343'); assert.equal(check.known, false); assert.equal(check.newTrades, 2); assert.equal(check.alreadyImported, 0);
  });

  await t.test('first import files trades under the account and a batch; the second adds nothing', async () => {
    const text = report('541479343', [['9001', '02'], ['9002', '03']]);
    const first = (await h({ action: 'import', text, confirmOwnership: true, filename: 'ReportHistory.html' })).body;
    assert.equal(first.imported, 2);
    const again = (await h({ action: 'import', text, confirmOwnership: true, filename: 'ReportHistory.html' })).body;
    assert.equal(again.imported, 0); assert.equal(again.duplicates, 2);
    assert.equal(await count('SELECT count(*) n FROM trades WHERE user_id=$1'), 2);
    assert.equal(await count('SELECT count(*) n FROM trades WHERE user_id=$1 AND broker_account_id IS NOT NULL AND import_batch_id IS NOT NULL'), 2);
    assert.equal(await count('SELECT count(*) n FROM import_batches WHERE user_id=$1'), 1);        // the empty second import leaves no batch
    const s = (await h(undefined, { method: 'GET' })).body;
    assert.equal(s.accounts.length, 1); assert.equal(s.accounts[0].trades, 2); assert.equal(s.batches[0].rowsNew, 2);
    const check = (await h({ action: 'import_check', text })).body;
    assert.equal(check.known, true); assert.equal(check.alreadyImported, 2); assert.equal(check.newTrades, 0);
  });

  await t.test('the same trade arriving under a different key is counted once', async () => {
    const copy = report('541479343', [['8001', '02']]);
    const r = (await h({ action: 'import', text: copy, confirmOwnership: true, filename: 'copy.html' })).body;
    assert.equal(r.imported, 0); assert.equal(r.duplicates, 1);
    assert.equal(await count('SELECT count(*) n FROM trades WHERE user_id=$1'), 2);
  });

  await t.test('a second account stays separate, and undoing one import leaves everything else alone', async () => {
    const other = report('12345678', [['7001', '04']]);
    await h({ action: 'import', text: other, confirmOwnership: true, filename: 'mine.html' });
    await pool.query(`INSERT INTO trades(user_id,opened_at,closed_at,market,symbol,side,r_multiple) VALUES($1,now()-interval '2 hours',now(),'forex','GBPUSD','long',1)`, [uid]);
    const s = (await h(undefined, { method: 'GET' })).body;
    assert.deepEqual(s.accounts.map(a => a.login).sort(), ['12345678', '541479343']);
    const batch = s.batches.find(b => b.filename === 'ReportHistory.html');
    const tradeId = (await pool.query('SELECT id FROM trades WHERE import_batch_id=$1 LIMIT 1', [batch.id])).rows[0].id;
    await pool.query(`INSERT INTO journal_entries(user_id,trade_id,date,note) VALUES($1,$2,'2026-11-02','kept my plan')`, [uid, tradeId]);
    const preview = (await h({ action: 'batch_delete_preview', id: batch.id })).body;
    assert.deepEqual([preview.trades, preview.withNotes], [2, 1]);
    assert.equal((await h({ action: 'batch_delete', id: batch.id })).body.removed, 2);
    assert.equal(await count('SELECT count(*) n FROM trades WHERE user_id=$1'), 2);                 // the other account's trade and the manual one
    assert.equal(await count('SELECT count(*) n FROM journal_entries WHERE user_id=$1'), 0);          // the note on a removed trade went with it
    assert.equal((await h({ action: 'batch_delete', id: batch.id })).status, 404);
    // The key was freed, so the same file can be brought in again.
    assert.equal((await h({ action: 'import', text: report('541479343', [['9001', '02']]), confirmOwnership: true })).body.imported, 1);
  });

  await t.test('deleting an account uses a fixed phrase and clears only its associated trades and statement', async () => {
    const acct = (await h(undefined, { method: 'GET' })).body.accounts.find(a => a.login === '12345678');
    await h({ action: 'account_update', id: acct.id, label: 'My live', kind: 'live' });
    assert.equal((await h({ action: 'account_delete', id: acct.id, confirmName: 'wrong' })).status, 400);
    const preview = (await h({ action: 'account_delete_preview', id: acct.id })).body;
    assert.equal(preview.confirmationPhrase,'DELETE ACCOUNT'); assert.equal(preview.trades,1);
    const legacy={currency:'USD',netProfit:-3896.52};
    await pool.query('UPDATE user_profile SET mt_statement_net=$2 WHERE user_id=$1',[uid,legacy]);
    assert.equal((await h({action:'account_delete',id:acct.id,confirmation:'DELETE'})).status,400);
    assert.deepEqual((await pool.query('SELECT mt_statement_net FROM user_profile WHERE user_id=$1',[uid])).rows[0].mt_statement_net,legacy);
    const outsider=randomUUID();await pool.query('INSERT INTO ledgerline_accounts VALUES($1)',[outsider]);
    await pool.query('INSERT INTO user_profile(user_id,mt_statement_net) VALUES($1,$2)',[outsider,legacy]);
    assert.equal((await h({action:'account_delete',id:acct.id,confirmation:'DELETE ACCOUNT'},{uid:outsider})).status,404);
    assert.equal((await h({action:'account_delete',id:acct.id,confirmation:'DELETE ACCOUNT'})).body.removed,1);
    assert.equal((await pool.query('SELECT mt_statement_net FROM user_profile WHERE user_id=$1',[uid])).rows[0].mt_statement_net,null);
    assert.deepEqual((await pool.query('SELECT mt_statement_net FROM user_profile WHERE user_id=$1',[outsider])).rows[0].mt_statement_net,legacy);
    assert.equal(await count(`SELECT count(*) n FROM trades WHERE user_id=$1 AND symbol='GBPUSD'`), 1);   // manual trade untouched
    assert.equal(await count('SELECT count(*) n FROM broker_accounts WHERE user_id=$1'), 1);
    assert.equal((await h({ action: 'account_update', id: acct.id, kind: 'prop' })).status, 404);
  });

  await t.test('undoing a batch clears its scoped statement but preserves another account’s value',async()=>{
    const text=report('12345678',[['7002','05']]);
    await h({action:'import',text,filename:'undo-test',confirmOwnership:true});
    const get=async()=>(await pool.query('SELECT mt_statement_net FROM user_profile WHERE user_id=$1',[uid])).rows[0].mt_statement_net;
    const keep={currency:'USD',netProfit:32,accountLogins:['541479343']};
    await pool.query('UPDATE user_profile SET mt_statement_net=$2 WHERE user_id=$1',[uid,keep]);
    const batch=(await h(undefined,{method:'GET'})).body.batches.find(b=>b.filename==='undo-test');
    assert.equal((await h({action:'batch_delete',id:batch.id})).body.removed,1);
    assert.deepEqual(await get(),keep);
    const own=(await h(undefined,{method:'GET'})).body.batches.find(b=>b.accountLogin==='541479343');
    assert.equal((await h({action:'batch_delete',id:own.id})).body.removed,1);
    assert.equal(await get(),null);
    assert.equal((await h({action:'import',text:report('541479343',[['9001','02']]),confirmOwnership:true})).body.imported,1);
  });

  await t.test('a live connection is tied to its first account, and disconnect can remove only its trades', async () => {
    const link = (await h({ action: 'link', label: 'My MT5', platform: 'mt5' })).body;
    const trade = (ticket, day) => ({ ticket, symbol: 'EURUSD', type: 'buy', volume: 0.1, open_time: Date.UTC(2026, 10, day, 9) / 1000, close_time: Date.UTC(2026, 10, day, 11) / 1000,
      open_price: 1.1, close_price: 1.11, sl: 1.095, tp: 1.12, commission: 0, profit: 100, swap: 0 });
    const sync = (account, trades) => call(api, 'ingest', { account, currency: 'USD', offset_seconds: 7200, trades }, { token: link.token });
    assert.equal((await sync('99887766', [trade('5001', 9), trade('5002', 10)])).body.imported, 2);
    const wrong = await sync('11112222', [trade('5003', 11)]);
    assert.equal(wrong.status, 409); assert.equal(wrong.body.reason, 'account_mismatch');
    assert.equal(await count(`SELECT count(*) n FROM trades WHERE user_id=$1 AND broker_ref LIKE 'mt:11112222:%'`), 0);
    assert.equal((await pool.query('SELECT server_utc_offset_minutes o FROM broker_accounts WHERE user_id=$1 AND login=$2', [uid, '99887766'])).rows[0].o, 120);
    assert.equal((await sync('99887766', [trade('5004', 12)])).body.imported, 1);
    assert.equal(await count(`SELECT count(*) n FROM import_batches WHERE user_id=$1 AND source='live'`), 1);   // one rolling batch per account per day
    const id = (await h(undefined, { method: 'GET' })).body.links[0].id;
    const keep = (await h({ action: 'revoke', id })).body;                                                    // disconnect only
    assert.equal(keep.links.length, 0);
    assert.equal(await count(`SELECT count(*) n FROM trades WHERE user_id=$1 AND broker_ref LIKE 'mt:99887766:%'`), 3);
    const link2 = (await h({ action: 'link', label: 'Second', platform: 'mt5' })).body;
    await call(api, 'ingest', { account: '55556666', trades: [trade('6001', 13)] }, { token: link2.token });
    const id2 = (await h(undefined, { method: 'GET' })).body.links[0].id;
    await h({ action: 'revoke', id: id2, deleteTrades: true });                                              // disconnect and remove its trades
    assert.equal(await count(`SELECT count(*) n FROM trades WHERE user_id=$1 AND broker_ref LIKE 'mt:55556666:%'`), 0);
    assert.equal(await count(`SELECT count(*) n FROM trades WHERE user_id=$1 AND broker_ref LIKE 'mt:99887766:%'`), 3);
  });
  await t.test('an account is either imported from files or connected live, never both', async () => {
    const trade = (ticket) => ({ ticket, symbol: 'EURUSD', type: 'buy', volume: 0.1, open_time: Date.UTC(2026, 10, 20, 9) / 1000, close_time: Date.UTC(2026, 10, 20, 11) / 1000,
      open_price: 1.1, close_price: 1.11, sl: 1.095, tp: 1.12, commission: 0, profit: 100, swap: 0 });
    // 541479343 was imported from a report earlier in this file: connecting it live is refused.
    const link = (await h({ action: 'link', label: 'Mixed', platform: 'mt5' })).body;
    const mixed = await call(api, 'ingest', { account: '541479343', trades: [trade('7001')] }, { token: link.token });
    assert.equal(mixed.status, 409); assert.equal(mixed.body.reason, 'report_imported');
    assert.equal(await count(`SELECT count(*) n FROM trades WHERE user_id=$1 AND broker_ref LIKE 'mt:541479343:7001'`), 0);
    // A different account connected live: a report for it is refused while the connection is on.
    assert.equal((await call(api, 'ingest', { account: '24681357', trades: [trade('7002')] }, { token: link.token })).body.imported, 1);
    const live = report('24681357', [['7003', '03']]);
    const refused = await h({ action: 'import', text: live, confirmOwnership: true, filename: 'live.html' });
    assert.equal(refused.status, 409);
    assert.match((await h({ action: 'import_check', text: live })).body.blocked, /live sync/);
    // Disconnecting frees the account for a report again.
    const id = (await h(undefined, { method: 'GET' })).body.links.find(l => true).id;
    await h({ action: 'revoke', id });
    assert.equal((await h({ action: 'import', text: live, confirmOwnership: true, filename: 'live.html' })).status, 200);
  });

});

test('migration 086 files existing imported trades under their own account and can be rolled back', { skip: !databaseUrl, timeout: 30_000 }, async t => {
  const schema = 'mt_acct_mig_' + randomUUID().replaceAll('-', '');
  const control = new pg.Pool({ connectionString: databaseUrl });
  const pool = new pg.Pool({ connectionString: databaseUrl, options: '-c search_path=' + schema + ',public' });
  t.after(async () => { await pool.end(); await control.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE').finally(() => control.end()); });
  await control.query('CREATE SCHEMA ' + schema);
  await pool.query(`CREATE TABLE ledgerline_accounts(firebase_uid text PRIMARY KEY);
    CREATE TABLE trades(id bigserial PRIMARY KEY,user_id text,broker_ref text);`);
  await pool.query(await migration('migrations/051_metatrader.sql'));
  await pool.query(`INSERT INTO ledgerline_accounts VALUES('u1')`);
  await pool.query(`INSERT INTO trades(user_id,broker_ref) VALUES('u1','mt:541479343:1'),('u1','mt:12345678:2'),('u1','mt:x:3')`);
  await pool.query(`INSERT INTO mt_imported(user_id,ref,trade_id,source) SELECT user_id,broker_ref,id,'report' FROM trades`);
  await pool.query(await migration('migrations/086_broker_accounts_batches.sql'));
  const filed = (await pool.query(`SELECT a.login FROM trades t JOIN broker_accounts a ON a.id=t.broker_account_id ORDER BY t.id`)).rows.map(r => r.login);
  assert.deepEqual(filed, ['541479343', '12345678', 'unknown']);
  await pool.query(await migration('migrations/086_broker_accounts_batches.sql'));
  assert.equal((await pool.query('SELECT count(*)::int n FROM broker_accounts')).rows[0].n, 3);
  await pool.query(await migration('rollback/086_broker_accounts_batches.sql'));
  assert.equal((await pool.query('SELECT count(*)::int n FROM trades')).rows[0].n, 3);        // trades survive the rollback

});
