import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import pg from 'pg';

// Freeze the report calendar date for boundary fixtures. All reporting
// logic, joins, date math and aggregation use the deployed PostgreSQL query.
const statsSql = readFileSync(new URL('../src/report-stats.sql', import.meta.url), 'utf8')
  .replace('now() AT TIME ZONE timezone', '$3::timestamptz AT TIME ZONE timezone');
const fixedDate = '2026-12-10T12:00:00Z';
const timezone = 'Asia/Kolkata';

test('reports count canonical CSV and MT5 closes by local execution day without inventing journal activity', {
  skip: !process.env.STREAK_TEST_DATABASE_URL,
}, async () => {
  const db = new pg.Client({connectionString:process.env.STREAK_TEST_DATABASE_URL,connectionTimeoutMillis:5000});
  await db.connect();
  const user = 'report-' + randomUUID(), other = 'report-' + randomUUID();
  async function add({owner=user, closedAt=null, source, ref=null, result=null, duplicate=null}) {
    const {rows:[trade]} = await db.query(`
      INSERT INTO trades (user_id,opened_at,closed_at,market,symbol,side,r_multiple,broker_ref,calendar_duplicate_of)
      VALUES($1,'2026-11-23T10:00:00Z',$2,'forex','EXAMPLE','long',$3,$4,$5) RETURNING id::text
    `, [owner,closedAt,result,ref,duplicate]);
    if (source) await db.query(`
      INSERT INTO mt_imported (user_id,ref,trade_id,source,imported_at)
      VALUES($1,$2,$3,$4,'2026-12-10T06:00:00Z')
    `, [owner,ref,trade.id,source]);
    return trade.id;
  }
  const read = async period => (await db.query(statsSql,[user,period,fixedDate])).rows[0];
  try {
    await db.query('BEGIN');
    await db.query('INSERT INTO ledgerline_accounts(firebase_uid) SELECT unnest($1::text[])',[[user,other]]);
    await db.query('INSERT INTO user_profile(user_id,timezone,max_trades_per_day,onboarded_at) SELECT unnest($1::text[]),$2,8,now()',[[user,other],timezone]);

    // Week starts at midnight Monday locally (18:30 UTC Sunday).
    const csv = await add({source:'report',ref:'mt:900:10',closedAt:'2026-12-06T18:30:00Z'});
    const live = await add({source:'live',ref:'mt:900:20',closedAt:'2026-12-07T18:30:00Z'});
    const additional = [];
    for (let i=0;i<7;i++) additional.push(await add({source:i%2?'live':'report',ref:'mt:900:'+String(100+i),closedAt:'2026-12-08T22:00:00Z'}));
    const manual = await add({closedAt:'2026-12-09T11:00:00Z',result:1.1});
    const sunday = await add({source:'live',ref:'mt:900:11',closedAt:'2026-12-06T18:29:59Z'});
    const monthStart = await add({source:'report',ref:'mt:900:12',closedAt:'2026-11-30T18:30:00Z'});
    await add({source:'report',ref:'mt:900:13',closedAt:'2026-11-30T18:29:59Z'});
    await add({source:'report',ref:'mt:900:14',closedAt:'2026-12-07T05:00:00Z',duplicate:live});
    await add({closedAt:'2026-12-10T18:30:00Z',result:1});
    await add({owner:other,closedAt:'2026-12-07T05:00:00Z',result:1});
    await add({});

    const week = await read('week');
    assert.equal(week.start_day,'2026-12-07');
    assert.deepEqual(week.numbers,{
      trades:10,tradeDays:3,score:null,adherence:null,checks:0,kept:0,checkedTrades:0,journaledTrades:0,overLimitDays:0,days:0,
    });
    assert.deepEqual(week.ids,[csv,live,...additional,manual]);
    assert.deepEqual(week.checked_ids,[]);
    assert.deepEqual(week.journaled_ids,[]);
    assert.deepEqual(week.trend,[]);
    const month = await read('month');
    assert.equal(month.start_day,'2026-12-01');
    assert.equal(month.numbers.tradeDays,5);
    assert.equal(month.numbers.trades,12);
    assert.deepEqual(month.ids,[csv,live,...additional,manual,sunday,monthStart]);

    const {rows:[rule]}=await db.query(`
      INSERT INTO rules(user_id,rule_key,text,hard,position) VALUES($1,'risk','Check planned risk',true,1) RETURNING id
    `,[user]);
    await db.query('INSERT INTO trade_checks(user_id,trade_id,rule_id,kept) VALUES($1,$2,$3,false)',[user,live,rule.id]);
    await db.query('INSERT INTO journal_entries(user_id,trade_id,date,note) VALUES($1,$2,$3,$4)',[user,csv,'2026-12-07','Reviewed execution timing']);
    await db.query("INSERT INTO streak_days(user_id,day,kind) VALUES($1,'2026-12-07','review')",[user]);
    const annotated=await read('week');
    assert.equal(annotated.numbers.adherence,0);
    assert.equal(annotated.numbers.checkedTrades,1);
    assert.equal(annotated.numbers.journaledTrades,1);
    assert.equal(annotated.numbers.days,1);
    assert.ok(Number.isFinite(annotated.numbers.score));
    assert.deepEqual(annotated.checked_ids,[live]);
    assert.deepEqual(annotated.journaled_ids,[csv]);
    assert.deepEqual(annotated.broken,[live]);
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
});
