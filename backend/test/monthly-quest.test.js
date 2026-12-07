import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import {monthlyGoals, monthlyQuest} from '../src/monthly-quest.js';

test('monthly badge can be completed solo and Friends is an alternate goal', () => {
  const solo = monthlyGoals({mine:8, friends:0, reviews:12, ruleChecks:8});
  assert.deepEqual(solo.filter(x=>x.complete).map(x=>x.key), ['days','reviews','ruleChecks']);
  const social = monthlyGoals({mine:8, friends:32, reviews:12, ruleChecks:7});
  assert.deepEqual(social.filter(x=>x.complete).map(x=>x.key), ['days','reviews','friends']);
  assert.equal(monthlyGoals({mine:7, friends:32, reviews:11, ruleChecks:7}).some(x=>x.complete),false);
});

test('Postgres monthly goals use the journal month and award once without friends', {skip:!process.env.STREAK_TEST_DATABASE_URL},async()=>{
  const db = new pg.Client({connectionString:process.env.STREAK_TEST_DATABASE_URL});
  await db.connect();
  try {
    await db.query('BEGIN');
    const uid=randomUUID(), friend=randomUUID(), pending=randomUUID();
    await db.query('INSERT INTO ledgerline_accounts(firebase_uid) SELECT unnest($1::text[])',[[uid,friend,pending]]);
    await db.query("INSERT INTO streak_friends(user_id,friend_user_id,status) VALUES($1,$2,'active'),($1,$3,'pending')",[uid,friend,pending]);
    await db.query(`INSERT INTO streak_days(user_id,day,kind)
      SELECT $1,day::date,'review' FROM generate_series('2026-12-01'::date,'2026-12-08'::date,interval '1 day') day
      UNION ALL SELECT $1,date '2026-12-09','rest'
      UNION ALL SELECT $1,date '2026-12-10','freeze'
      UNION ALL SELECT $2,date '2026-12-05','trade'
      UNION ALL SELECT $2,date '2026-12-31','review'
      UNION ALL SELECT $3,date '2026-12-08','review'`,[uid,friend,pending]);
    const {rows:trades}=await db.query(`INSERT INTO trades(user_id,opened_at,closed_at,reviewed_at,market,symbol,side,r_multiple)
      SELECT $1,'2026-11-30T00:00Z','2026-11-30T01:00Z','2026-11-30T19:00Z','forex','TEST','long',0 FROM generate_series(1,12)
      RETURNING id`,[uid]);
    const {rows:[rule]}=await db.query("INSERT INTO rules(user_id,rule_key,text,hard,position) VALUES($1,'test','Test',true,1) RETURNING id",[uid]);
    await db.query("INSERT INTO trade_checks(user_id,trade_id,rule_id,kept) SELECT $1,unnest($2::bigint[]),$3,false",[uid,trades.slice(0,8).map(x=>x.id),rule.id]);
    const november=await monthlyQuest(db,uid,'2026-11-30','Asia/Kolkata');
    assert.equal(november.goals.find(g=>g.key==='reviews').current,0);
    assert.equal(november.badgeEarned,false);
    const december=await monthlyQuest(db,uid,'2026-12-10','Asia/Kolkata');
    assert.equal(december.completed,3);
    assert.equal(december.badgeEarned,true);
    assert.deepEqual([december.mine,december.friends,december.friendCount],[8,1,1]);
    assert.deepEqual(december.earnedMonths,['2026-12']);
    await monthlyQuest(db,uid,'2026-12-10','Asia/Kolkata');
    const january=await monthlyQuest(db,uid,'2027-01-10','Asia/Kolkata');
    assert.equal(january.completed,0);
    assert.equal(january.badgeEarned,false);
    assert.deepEqual(january.earnedMonths,['2026-12']);
    assert.equal((await db.query("SELECT * FROM badges_earned WHERE user_id=$1 AND badge_key='monthly-quest'",[uid])).rowCount,1);
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
});
