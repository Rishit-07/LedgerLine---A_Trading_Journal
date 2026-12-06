import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { clearTradeHistory } from '../src/account-data.js';

const url = process.env.BILLING_TEST_DATABASE_URL || process.env.STREAK_TEST_DATABASE_URL;
test('clearing trade history removes trades, notes and import records, keeps the account, and revokes live links', { skip: !url }, async t => {
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  const schema = 'clear_' + randomUUID().replaceAll('-', '').slice(0, 10);
  await pool.query(`CREATE SCHEMA ${schema}`);
  const client = await pool.connect();
  await client.query(`SET search_path=${schema}`);
  t.after(async () => { client.release(); await pool.query(`DROP SCHEMA ${schema} CASCADE`); await pool.end(); });
  await client.query(`CREATE TABLE trades(id bigserial,user_id text,PRIMARY KEY(user_id,id));
    CREATE TABLE journal_entries(user_id text,trade_id bigint,FOREIGN KEY(user_id,trade_id) REFERENCES trades(user_id,id) ON DELETE CASCADE);
    CREATE TABLE mt_imported(user_id text,ref text);
    CREATE TABLE mt_links(user_id text,revoked_at timestamptz);`);
  for (const u of ['a', 'b']) {
    await client.query('INSERT INTO trades(user_id) VALUES($1),($1)', [u]);
    await client.query('INSERT INTO journal_entries SELECT user_id,id FROM trades WHERE user_id=$1', [u]);
    await client.query('INSERT INTO mt_imported VALUES($1,$2)', [u, 'mt:1:1']);
    await client.query('INSERT INTO mt_links(user_id) VALUES($1)', [u]);
  }
  const pooled = { connect: async () => ({ query: (...a) => client.query(...a), release() {} }) };
  assert.equal(await clearTradeHistory(pooled, 'a'), 2);
  const n = async (sql) => Number((await client.query(sql)).rows[0].n);
  assert.equal(await n(`SELECT count(*) n FROM trades WHERE user_id='a'`), 0);
  assert.equal(await n(`SELECT count(*) n FROM journal_entries WHERE user_id='a'`), 0);
  assert.equal(await n(`SELECT count(*) n FROM mt_imported WHERE user_id='a'`), 0);
  assert.equal(await n(`SELECT count(*) n FROM mt_links WHERE user_id='a' AND revoked_at IS NOT NULL`), 1);
  assert.equal(await n(`SELECT count(*) n FROM trades WHERE user_id='b'`), 2);
  assert.equal(await n(`SELECT count(*) n FROM mt_links WHERE user_id='b' AND revoked_at IS NULL`), 1);
});
