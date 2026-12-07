import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createLedgerBotApi, noteFor } from '../src/ledger-bot.js';

const BANNED=/profit|loss|p&l|pnl|[$₹€£]|\btips?\b|predict|forecast|\bbuy\b|\bsell\b|\btarget\b/i;
test('mascot labels recorded closes separately from streaks and rule checks',()=>{
 assert.match(noteFor({streak:{current:5}}),/current streak is 5 days/);
 assert.match(noteFor({streak:{current:1},enough_data:true,rules_followed_pct:82.4}),/82% of your recent rule checks/);
 assert.equal(noteFor({streak:{current:9},journal_days_30:2,closed_days_30:7}), 'In the 30 days through today, your journal shows closed trades on 7 days.');
 assert.match(noteFor({journal_days_30:7}),/process, not the result/);
 for(const s of [{streak:{current:9}},{enough_data:true,rules_followed_pct:60},{closed_days_30:3},{}])assert.ok(!BANNED.test(noteFor(s)));
 assert.match(noteFor({enough_data:true,rules_followed_pct:NaN,closed_days_30:0}),/process/);
});

const dbUrl = process.env.STREAK_TEST_DATABASE_URL || process.env.BILLING_TEST_DATABASE_URL;
test('mascot counts distinct local close dates across report, manual and bridge records', { skip: !dbUrl }, async (t) => {
 const schema = 'ledger_bot_' + randomUUID().replaceAll('-', '');
 const admin = new pg.Pool({ connectionString: dbUrl });
 const db = new pg.Pool({ connectionString: dbUrl, options: '-c search_path='+schema+',public' });
 await admin.query('CREATE SCHEMA ' + schema);
 t.after(async () => { await db.end(); await admin.query('DROP SCHEMA ' + schema + ' CASCADE').finally(() => admin.end()); });
 await db.query(`
   CREATE TABLE user_profile(user_id text PRIMARY KEY, timezone text);
   CREATE TABLE ledger_bot_settings(user_id text PRIMARY KEY, pop boolean);
   CREATE TABLE trades(id int PRIMARY KEY, user_id text, closed_at timestamptz, source text, calendar_duplicate_of int);
   INSERT INTO user_profile VALUES ('own','Asia/Kolkata'),('other','UTC');
   INSERT INTO trades VALUES
     (1,'own','2026-11-07T18:29:59Z','csv',NULL),
     (2,'own','2026-11-07T18:30:00Z','csv',NULL),
     (3,'own','2026-11-07T23:00Z','csv',NULL),
     (4,'own','2026-11-08T23:00Z','manual',NULL),
     (5,'own','2026-11-12T23:00Z','csv',4),
     (6,'own','2026-12-06T19:00Z','mt5',NULL),
     (7,'own','2026-12-07T18:30Z','mt5',NULL),
     (8,'own',NULL,'manual',NULL),
     (9,'other','2026-11-27T23:00Z','csv',NULL);
 `);
 const handler = createLedgerBotApi(db, { authenticate: async () => ({ uid: 'own' }), now: () => new Date('2026-12-07T10:00Z') });
 let status, payload;
 await handler({ method:'GET', url:'/api/ledger-bot?note=1' }, {writeHead:s=>{status=s;},end:b=>{payload=JSON.parse(b);}});
 assert.equal(status,200);
 assert.deepEqual(payload, {pop:true,note:'In the 30 days through today, your journal shows closed trades on 3 days.'});
});
