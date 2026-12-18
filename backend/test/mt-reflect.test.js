import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import pg from 'pg';
import { createDashboardHandler } from '../src/dashboard.js';
import { createCalendarHandlers } from '../src/calendar.js';
import { createStreakApi } from '../src/streak-api.js';
import { createStreakStore } from '../src/streak-store.js';
import { createMetaTraderApi } from '../src/metatrader.js';

async function call(handler, uid, { url = '/', body } = {}) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  Object.assign(request, { url, method: body === undefined ? 'GET' : 'POST', uid, headers: { 'content-type': 'application/json' } });
  const response = { writeHead(s) { this.status = s; }, end(p) { this.body = JSON.parse(p); } };
  await handler(request, response);
  return response;
}

test('imported MetaTrader trades reach the calendar in the profile timezone, add their market, and can be rule-checked', {
  skip: !process.env.STREAK_TEST_DATABASE_URL,
}, async () => {
  const db = new pg.Client({ connectionString: process.env.STREAK_TEST_DATABASE_URL });
  await db.connect();
  try {
    await db.query('BEGIN');
    const uid = 'mt-reflect-' + randomUUID();
    await db.query('INSERT INTO ledgerline_accounts (firebase_uid) VALUES ($1)', [uid]);
    await db.query(`INSERT INTO user_profile (user_id, display_name, markets, timezone, onboarded_at, streak_exchanges)
      VALUES ($1,'Mira',ARRAY['stocks'],'America/New_York',now(),'{}')`, [uid]);
    await db.query("INSERT INTO rules(user_id,rule_key,text,hard,position) VALUES ($1,'risk','Risk 1% or less',true,1),($1,'plan','Followed my plan',false,2)", [uid]);
    const pool = { query: (...a) => db.query(...a), connect: async () => ({ release() {},
      query: (sql, v) => db.query({ BEGIN: 'SAVEPOINT r', COMMIT: 'RELEASE SAVEPOINT r', ROLLBACK: 'ROLLBACK TO SAVEPOINT r' }[sql] ?? sql, v) }) };
    const authenticate = async (r) => ({ uid: r.uid });
    const now = new Date();
    // The dashboard looks back from the real clock, so the sample trade is placed a few days before today.
    const closed = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 3, 2, 30));
    const opened = new Date(closed.getTime() - 90 * 60000), nyDay = new Date(closed.getTime() - 3 * 3600000).toISOString().slice(0, 10), utcDay = closed.toISOString().slice(0, 10);
    const mt = createMetaTraderApi(pool, { authenticate, now: () => now });
    // closed 02:30 UTC = 21:30 the evening before in New York
    const trade = { ref: 'mt:1:1', symbol: 'XAUUSD', market: 'forex', side: 'long', qty: 1, entry: 100, exit: 102, stop: 99, target: null, fees: null,
      openedAt: opened, closedAt: closed, result: 2 };
    assert.equal((await mt.store(uid, [trade], 'report', Infinity)).imported, 1);
    const { rows: [p] } = await db.query('SELECT markets FROM user_profile WHERE user_id=$1', [uid]);
    assert.deepEqual(p.markets, ['forex', 'stocks']);

    const calendar = createCalendarHandlers(pool, authenticate, { now: () => now });
    const month = await call(calendar.month, uid, { url: '/?month=' + nyDay.slice(0, 7) });
    assert.equal(month.status, 200); assert.equal(month.body.tradeCount, 1);
    const day = await call(calendar.day, uid, { url: '/?date=' + nyDay });
    assert.equal(day.status, 200); assert.equal(day.body.trades.length, 1, 'trade sits on the New York day');
    assert.equal((await call(calendar.day, uid, { url: '/?date=' + utcDay })).body.trades.length, 0);

    const dash = await call(createDashboardHandler(pool, authenticate), uid);
    assert.equal(dash.status, 200); assert.equal(dash.body.streakTimezone, 'America/New_York');
    assert.equal(dash.body.recentTrades.length, 1);

    const store = createStreakStore(pool, () => now);
    const api = createStreakApi(pool, authenticate, store, {});
    const { rows: rules } = await db.query('SELECT id::text FROM rules WHERE user_id=$1 ORDER BY position', [uid]);
    const { rows: [t] } = await db.query('SELECT id::text FROM trades WHERE user_id=$1', [uid]);
    assert.equal((await call(api.journalRules, uid, { body: { tradeId: t.id, rules: {} } })).status, 400);
    assert.equal((await call(api.journalRules, uid, { body: { tradeId: t.id, rules: { [rules[0].id]: true, [rules[1].id]: false } } })).status, 200);
    const { rows: checks } = await db.query('SELECT kept FROM trade_checks WHERE user_id=$1 AND trade_id=$2 ORDER BY rule_id', [uid, t.id]);
    assert.deepEqual(checks.map((c) => c.kept), [true, false]);
    assert.ok((await call(api.journalRules, 'someone-else', { body: { tradeId: t.id, rules: { [rules[0].id]: true } } })).status >= 400);
  } finally { await db.query('ROLLBACK').catch(() => {}); await db.end(); }
});
