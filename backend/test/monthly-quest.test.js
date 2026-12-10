import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import {creditDailyQuest, dailyQuestChecks, monthlyQuest, questsForDay} from '../src/monthly-quest.js';
import {createStreakStore} from '../src/streak-store.js';
import {shiftDay} from '../src/streak-logic.js';

test('three daily quests rotate by calendar date only and award exactly one point each', () => {
  const start='2026-12-07';
  const today=questsForDay(start);
  const tomorrow=questsForDay(shiftDay(start,1));
  assert.equal(new Set(today).size,3);
  assert.equal(new Set(tomorrow).size,3);
  assert.notDeepEqual(today,tomorrow);
  assert.equal(new Set(Array.from({length:4},(_,i)=>questsForDay(shiftDay(start,i)).join())).size,4);
  assert.deepEqual(dailyQuestChecks(start,new Set(today)).map(x=>[x.key,x.current,x.points]),today.map(key=>[key,1,1]));
  assert.deepEqual(dailyQuestChecks(shiftDay(start,1),new Set()).map(x=>[x.key,x.current]),tomorrow.map(key=>[key,0]));
});

test('Postgres rotates at journal midnight without completion and excludes the previous month', {skip:!process.env.STREAK_TEST_DATABASE_URL}, async()=>{
  const db=new pg.Client({connectionString:process.env.STREAK_TEST_DATABASE_URL});
  await db.connect();
  try{
    await db.query('BEGIN');
    const uid=randomUUID(), other=randomUUID();
    await db.query('INSERT INTO ledgerline_accounts(firebase_uid) SELECT unnest($1::text[])',[[uid,other]]);
    const add=async({owner=uid,closed=true,duplicateOf=null,reviewed=null}={})=>(await db.query(`
      INSERT INTO trades(user_id,opened_at,closed_at,reviewed_at,market,symbol,side,r_multiple,calendar_duplicate_of)
      VALUES($1,'2026-10-29T00:00Z',CASE WHEN $2 THEN '2026-10-29T01:00Z'::timestamptz END,$3,'forex','TEST','long',CASE WHEN $2 THEN 0 END,$4)
      RETURNING id`,[owner,closed,reviewed,duplicateOf])).rows[0].id;
    const valid=await add(), otherId=await add({owner:other}), open=await add({closed:false}), duplicate=await add({duplicateOf:valid});
    const date='2026-12-01', next=shiftDay(date,1), target=questsForDay(date).find(key=>key!=='review');
    const omitted=['ruleChecks','note','mood'].find(key=>!questsForDay(date).includes(key));
    for(const id of [otherId,open,duplicate]) await creditDailyQuest(db,uid,date,target,id);
    if(omitted) await creditDailyQuest(db,uid,date,omitted,valid);
    assert.equal((await monthlyQuest(db,uid,date,'Asia/Kolkata')).points,0);
    await creditDailyQuest(db,uid,date,target,valid);
    await creditDailyQuest(db,uid,date,target,valid);
    const first=await monthlyQuest(db,uid,date,'Asia/Kolkata');
    assert.equal(first.points,1);
    assert.equal(first.resetAt.toISOString(),'2026-12-01T18:30:00.000Z');
    assert.equal(first.daily.filter(x=>x.complete).length,1);
    const second=await monthlyQuest(db,uid,next,'Asia/Kolkata');
    assert.equal(second.points,1);
    assert.notDeepEqual(second.daily.map(x=>x.key),first.daily.map(x=>x.key));
    assert.ok(second.daily.every(x=>!x.complete));
    await add({reviewed:'2026-11-29T19:00Z'}); // Nov 30 local.
    if(questsForDay(date).includes('review')) await add({reviewed:'2026-11-30T19:00Z'}); // Dec 1 local.
    const december=await monthlyQuest(db,uid,date,'Asia/Kolkata');
    assert.equal(december.points,questsForDay(date).includes('review')?2:1);
    const dst=await monthlyQuest(db,uid,'2026-03-08','America/New_York');
    assert.equal(dst.resetAt.toISOString(),'2026-03-09T04:00:00.000Z');
    const rollover=await monthlyQuest(db,uid,'2027-01-01','Asia/Kolkata');
    assert.equal(rollover.points,0);
    assert.equal(rollover.badgeEarned,false);
  }finally{
    await db.query('ROLLBACK');
    await db.end();
  }
});

test('Postgres awards on the qualifying journal save at 30 points and keeps past awards', {skip:!process.env.STREAK_TEST_DATABASE_URL}, async()=>{
  const pool=new pg.Pool({connectionString:process.env.STREAK_TEST_DATABASE_URL});
  const uid=randomUUID();
  try{
    await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)',[uid]);
    await pool.query("INSERT INTO user_profile(user_id,timezone,onboarded_at) VALUES($1,'UTC',now())",[uid]);
    await pool.query("INSERT INTO streak_monthly_badges(user_id,month_start) VALUES($1,'2026-10-01')",[uid]);
    await pool.query("INSERT INTO badges_earned(user_id,badge_key) VALUES($1,'monthly-quest')",[uid]);
    const add=async(day)=>(await pool.query(`
      INSERT INTO trades(user_id,opened_at,closed_at,reviewed_at,market,symbol,side,r_multiple)
      VALUES($1,'2026-11-29T00:00Z','2026-11-29T01:00Z',$2,'forex','TEST','long',0) RETURNING id
    `,[uid,day+'T12:00Z'])).rows[0].id;
    for(let i=0;i<9;i++){
      const day=shiftDay('2026-12-01',i), tradeId=await add(day);
      for(const key of questsForDay(day).filter(key=>key!=='review')) await creditDailyQuest(pool,uid,day,key,tradeId);
    }
    const day='2026-12-10', tradeId=await add(day);
    const actions=questsForDay(day).filter(key=>key!=='review');
    for(const key of actions.slice(0,-1)) await creditDailyQuest(pool,uid,day,key,tradeId);
    assert.equal((await monthlyQuest(pool,uid,day,'UTC')).points,29);
    const store=createStreakStore(pool,()=>new Date(day+'T12:01Z'));
    const {streak}=await store.recomputeStreak(uid,db=>creditDailyQuest(db,uid,day,actions.at(-1),tradeId),{trackDailyQuest:true});
    assert.ok(streak.badges.some(({key})=>key==='monthly-quest'));
    assert.deepEqual(streak.milestoneHaptic, { kind: 'badge', key: 'quest:2026-12' });
    const earned=await monthlyQuest(pool,uid,day,'UTC');
    assert.equal(earned.points,30);
    assert.equal(earned.badgeEarned,true);
    assert.equal(earned.badgeJustEarned,false);
    assert.deepEqual(earned.earnedMonths,['2026-12','2026-10']);
    assert.equal((await pool.query("SELECT 1 FROM streak_monthly_badges WHERE user_id=$1 AND month_start='2026-12-01'",[uid])).rowCount,1);
    assert.equal((await pool.query("SELECT 1 FROM badges_earned WHERE user_id=$1 AND badge_key='monthly-quest'",[uid])).rowCount,1);
  }finally{
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=$1',[uid]);
    await pool.end();
  }
});
