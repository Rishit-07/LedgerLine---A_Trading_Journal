import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import test from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import pg from 'pg';
import sharp from 'sharp';
import { createAccountDataApi } from '../src/account-data.js';

const database = process.env.BILLING_TEST_DATABASE_URL || process.env.STREAK_TEST_DATABASE_URL;
test('authenticated ZIP exports all the owner’s screenshots and leaves the journal untouched', { skip: !database }, async t => {
  const pool = new pg.Pool({ connectionString: database });
  const owner = randomUUID(), other = randomUUID();
  const db = createAccountDataApi(pool, async (request, response) => {
    if (request.headers.authorization === 'Bearer qa-owner') return { uid: owner };
    response.writeHead(401); response.end(); return null;
  });
  const server = createServer((request,response) => db.export(request,response));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=ANY($1)', [[owner, other]]);
    await pool.end();
  });
  await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES ($1),($2)', [owner,other]);
  const images = await Promise.all(['red','blue'].map(background => sharp({ create:{ width:2,height:2,channels:3,background } }).jpeg().toBuffer()));
  const addTrade = async uid => {
    const { rows:[{id}] } = await pool.query("INSERT INTO trades(user_id,market,symbol,side) VALUES($1,'forex','EURUSD','long') RETURNING id", [uid]);
    await pool.query("INSERT INTO trade_screenshots(user_id,trade_id,stage,image) VALUES($1,$2,'before',$3),($1,$2,'after',$4)", [uid,id,...images]);
    return id;
  };
  const expected = [];
  for(let i=0;i<5;i++) expected.push(await addTrade(owner)); // More than one screenshot batch.
  const privateId = await addTrade(other);
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const path = 'http://127.0.0.1:'+server.address().port+'/api/account/export';
  const headers = { authorization: 'Bearer qa-owner' };
  const denied = await fetch(path+'?format=zip');
  assert.equal(denied.status,401);
  const response = await fetch(path+'?format=zip&uid='+other, { headers });
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'application/zip');
  assert.match(response.headers.get('cache-control'),/no-store/);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const records = JSON.parse(strFromU8(files['ledgerline-export.json']));
  assert.equal(records.screenshots.count,10);
  assert.equal(records.tables.trades.length,5);
  assert.equal(Object.keys(files).length,11);
  for (const id of expected) {
    for (const [i,stage] of ['before','after'].entries()) {
      assert.deepEqual(Buffer.from(files[`screenshots/trade-${id}-${stage}.jpg`]),images[i]);
    }
  }
  assert.equal(files[`screenshots/trade-${privateId}-before.jpg`],undefined);
  const legacy = await fetch(path, {headers}).then(r=>r.json());
  assert.equal(legacy.tables.trade_screenshots.length,10);
  assert.equal(legacy.tables.trade_screenshots[0].image,undefined);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM trades WHERE user_id=$1',[owner])).rows[0].n,5);
});
