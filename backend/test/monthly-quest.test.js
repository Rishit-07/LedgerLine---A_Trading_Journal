import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import {dailyQuestChecks, monthlyQuest} from '../src/monthly-quest.js';
import {createStreakStore} from '../src/streak-store.js';

test('daily quests show independent progress and cap each task at one', () => {
  assert.deepEqual(dailyQuestChecks(0,0).map(x=>x.current),[0,0]);
  assert.deepEqual(dailyQuestChecks(3,0).map(x=>x.complete),[true,false]);
  assert.deepEqual(dailyQuestChecks(3,2).map(x=>[x.current,x.target,x.complete]),[[1,1,true],[1,1,true]]);
});

test('Postgres daily quests count distinct local review dates, preserve earned history, and award once', {skip:!process.env.STREAK_TEST_DATABASE_URL},async()=>{
  const db = new pg.Client({connectionString:process.env.STREAK_TEST_DATABASE_URL});
  await db.connect();
  try {
    await db.query('BEGIN');
    const uid=randomUUID(), other=randomUUID();
    await db.query('INSERT INTO ledgerline_accounts(firebase_uid) SELECT unnest($1::text[])',[[uid,other]]);
    const add = async ({owner=uid,reviewed,closed=true,check=true,duplicateOf=null})=>{
      const {rows:[trade]}=await db.query(`INSERT INTO trades(user_id,opened_at,closed_at,reviewed_at,market,symbol,side,r_multiple,calendar_duplicate_of)
        VALUES($1,'2026-11-29T00:00Z',CASE WHEN $3 THEN '2026-11-29T01:00Z'::timestamptz END,$2,'forex','TEST','long',CASE WHEN $3 THEN 0 END,$4)
        RETURNING id`,[owner,reviewed,closed,duplicateOf]);
      if(check) {
        const {rows:[rule]}=await db.query(`INSERT INTO rules(user_id,rule_key,text,hard,position)
          VALUES($1,$2,'Test',true,1) RETURNING id`,[owner,'test-'+trade.id]);
        // A recorded rule break counts as a check, not as a rule kept.
        await db.query('INSERT INTO trade_checks(user_id,trade_id,rule_id,kept) VALUES($1,$2,$3,false)',[owner,trade.id,rule.id]);
      }
      return trade.id;
    };
    await db.query('INSERT INTO streak_monthly_badges(user_id,month_start) VALUES($1,$2)',[uid,'2026-10-01']);
    await db.query("INSERT INTO badges_earned (user_id,badge_key) VALUES($1,'monthly-quest')",[uid]);

    // 19:00 UTC falls on the following date in Kolkata. All of these trades are older than December.
    const anchor=await add({reviewed:'2026-11-30T19:00Z'});
    for(const day of [1,2,3,4,5,6]) await add({reviewed:`2026-12-0${day}T19:00Z`});
    await add({reviewed:'2026-12-01T03:00Z'}); // Several on one day still count once.
    await add({reviewed:'2026-12-07T19:00Z',check:false});
    await add({owner:other,reviewed:'2026-12-07T19:00Z'});
    await add({reviewed:'2026-12-07T19:00Z',closed:false});
    await add({reviewed:'2026-12-07T19:00Z',duplicateOf:anchor});
    await add({reviewed:'2026-12-10T19:00Z'}); // Future local date.
    await add({reviewed:null});
    await db.query("INSERT INTO streak_days(user_id,day,kind) VALUES($1,date '2026-12-08','rest'),($1,date '2026-12-09','freeze')",[uid]);

    const october=await monthlyQuest(db,uid,'2026-10-31','Asia/Kolkata');
    assert.equal(october.completedDays,0);
    assert.equal(october.badgeEarned,true);
    const november=await monthlyQuest(db,uid,'2026-11-30','Asia/Kolkata');
    assert.equal(november.completedDays,0);
    assert.deepEqual(november.daily.map(x=>x.current),[0,0]);
    assert.equal(november.badgeEarned,false);

    const before=await monthlyQuest(db,uid,'2026-12-08','Asia/Kolkata');
    assert.equal(before.completedDays,7);
    assert.deepEqual(before.daily.map(x=>x.current),[1,0]);
    assert.equal(before.badgeEarned,false);
    await add({reviewed:'2026-12-08T03:00Z'});
    const after=await monthlyQuest(db,uid,'2026-12-08','Asia/Kolkata');
    assert.equal(after.completedDays,8);
    assert.deepEqual(after.daily.map(x=>x.complete),[true,true]);
    assert.equal(after.badgeEarned,true);
    assert.deepEqual(after.earnedMonths,['2026-12','2026-10']);
    const nextDay=await monthlyQuest(db,uid,'2026-12-09','Asia/Kolkata');
    assert.deepEqual(nextDay.daily.map(x=>x.current),[0,0]);
    assert.equal(nextDay.completedDays,8);
    const january=await monthlyQuest(db,uid,'2027-01-10','Asia/Kolkata');
    assert.equal(january.completedDays,0);
    assert.equal(january.badgeEarned,false);
    assert.deepEqual(january.earnedMonths,['2026-12','2026-10']);
    assert.equal((await db.query("SELECT * FROM badges_earned WHERE user_id=$1 AND badge_key='monthly-quest'",[uid])).rowCount,1);
    assert.equal((await db.query("SELECT * FROM streak_monthly_badges WHERE user_id=$1",[uid])).rowCount,2);
  } finally {
    await db.query('ROLLBACK');
    await db.end();
  }
});

test('Postgres awards the badge in the qualifying journal save, without opening Friends', {skip:!process.env.STREAK_TEST_DATABASE_URL},async()=>{
  const pool = new pg.Pool({connectionString:process.env.STREAK_TEST_DATABASE_URL});
  const uid=randomUUID();
  try {
    await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)',[uid]);
    await pool.query("INSERT INTO user_profile(user_id,timezone,onboarded_at) VALUES($1,'UTC',now())",[uid]);
    const {rows:[rule]}=await pool.query("INSERT INTO rules(user_id,rule_key,text,hard,position) VALUES($1,'test','Test',true,1) RETURNING id",[uid]);
    await pool.query(`
      WITH prior AS (
        INSERT INTO trades(user_id,opened_at,closed_at,reviewed_at,market,symbol,side,r_multiple)
        SELECT $1,'2026-11-29T00:00Z','2026-11-29T01:00Z',day,'forex','TEST','long',0
        FROM generate_series('2026-12-01T12:00Z'::timestamptz,'2026-12-07T12:00Z'::timestamptz,interval '1 day') day
        RETURNING id
      )
      INSERT INTO trade_checks(user_id,trade_id,rule_id,kept)
      SELECT $1,prior.id,$2,true FROM prior`,[uid,rule.id]);
    const {rows:[trade]}=await pool.query(`INSERT INTO trades(user_id,opened_at,closed_at,reviewed_at,market,symbol,side,r_multiple)
      VALUES($1,'2026-11-29T00:00Z','2026-11-29T01:00Z','2026-12-08T12:00Z','forex','TEST','long',0)
      RETURNING id`,[uid]);
    const store=createStreakStore(pool,()=>new Date('2026-12-08T12:01Z'));
    const {streak}=await store.recomputeStreak(uid,(db)=>db.query(
      'INSERT INTO trade_checks(user_id,trade_id,rule_id,kept) VALUES($1,$2,$3,true)',[uid,trade.id,rule.id]
    ),{trackDailyQuest:true});
    assert.equal(streak.badges.some(({key})=>key==='monthly-quest'),true);
    assert.equal((await pool.query("SELECT 1 FROM streak_monthly_badges WHERE user_id=$1 AND month_start='2026-12-01'",[uid])).rowCount,1);
  } finally {
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=$1',[uid]);
    await pool.end();
  }
});
