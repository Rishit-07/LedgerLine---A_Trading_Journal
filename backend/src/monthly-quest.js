import { countedTrade } from './trade-count-scope.js';

export const MONTHLY_QUEST_BADGE = 'monthly-quest';
export const MONTHLY_QUEST_POINTS_TARGET = 30;
export const DAILY_QUEST_POINTS = 1;
const questKeys = Object.freeze(['review', 'ruleChecks', 'note', 'mood']);

// Rotate one quest out per calendar day. Only the date, not completion, picks the lineup.
export function questsForDay(day) {
  const offset = Math.floor(Date.parse(day + 'T00:00:00Z') / 86_400_000);
  const omitted = ((offset % questKeys.length) + questKeys.length) % questKeys.length;
  return questKeys.filter((_, index) => index !== omitted);
}

export function dailyQuestChecks(day, credited) {
  return questsForDay(day).map(key => ({
    key, current: Number(credited.has(key)), target: 1, points: DAILY_QUEST_POINTS, complete: credited.has(key),
  }));
}

const creditTable = async (db) => (await db.query(
  "SELECT to_regclass('streak_daily_quest_credits') IS NOT NULL AS exists",
)).rows[0].exists;

/** Record a real saved action only on its own local date and only if that quest is assigned. */
export async function creditDailyQuest(db, uid, day, key, tradeId) {
  if (!questsForDay(day).includes(key) || !await creditTable(db)) return;
  await db.query(`
    INSERT INTO streak_daily_quest_credits (user_id, day, quest_key)
    SELECT $1,$2::date,$3 FROM trades t
    WHERE t.user_id=$1 AND t.id=$4 AND t.closed_at IS NOT NULL AND ${countedTrade}
    ON CONFLICT DO NOTHING
  `, [uid, day, key, tradeId]);
}

export async function monthlyQuest(db, uid, today, timezone) {
  const label = today.slice(0, 7);
  const available = await creditTable(db);
  const {rows:[ready]} = await db.query(`SELECT ((($1::date+1)::timestamp) AT TIME ZONE $2) AS "resetAt",
    (to_regclass('streak_monthly_badges') IS NOT NULL AND
      EXISTS (SELECT 1 FROM badge_catalog WHERE key=$3)) AS "badgeAvailable"`, [today, timezone, MONTHLY_QUEST_BADGE]);
  const {rows:reviews} = await db.query(`
    SELECT DISTINCT to_char(t.reviewed_at AT TIME ZONE $3,'YYYY-MM-DD') AS day
    FROM trades t WHERE t.user_id=$1 AND t.closed_at IS NOT NULL AND ${countedTrade}
      AND t.reviewed_at >= ($2::date::timestamp AT TIME ZONE $3)
      AND t.reviewed_at < ((($4::date + 1)::timestamp) AT TIME ZONE $3)
  `, [uid, label + '-01', timezone, today]);
  const {rows:actions} = available ? await db.query(`
    SELECT to_char(day,'YYYY-MM-DD') AS day, quest_key AS key
    FROM streak_daily_quest_credits WHERE user_id=$1 AND day BETWEEN $2::date AND $3::date
  `, [uid, label + '-01', today]) : {rows:[]};
  const byDay = new Map();
  const credit = (day,key) => {
    if (!byDay.has(day)) byDay.set(day,new Set());
    byDay.get(day).add(key);
  };
  for (const {day} of reviews) credit(day,'review');
  for (const {day,key} of actions) credit(day,key);
  let points = 0;
  for (const [day,credited] of byDay) points += dailyQuestChecks(day,credited).filter(goal=>goal.complete).length;
  let earnedMonths = [], badgeJustEarned = false;
  if (ready.badgeAvailable) {
    if (available && points >= MONTHLY_QUEST_POINTS_TARGET) {
      const { rows: [award] } = await db.query(`
        WITH achievement AS (
          INSERT INTO streak_monthly_badges (user_id, month_start)
          VALUES ($1,$2::date) ON CONFLICT (user_id,month_start) DO NOTHING RETURNING 1
        ), catalog AS (
          INSERT INTO badges_earned (user_id,badge_key) VALUES ($1,$3)
          ON CONFLICT (user_id,badge_key) DO NOTHING
        )
        SELECT EXISTS(SELECT 1 FROM achievement) AS awarded
      `, [uid, label + '-01', MONTHLY_QUEST_BADGE]);
      badgeJustEarned = award?.awarded === true;
    }
    const { rows } = await db.query(`
      SELECT to_char(month_start,'YYYY-MM') AS month FROM streak_monthly_badges
      WHERE user_id=$1 ORDER BY month_start DESC
    `, [uid]);
    earnedMonths = rows.map(row=>row.month);
  }
  return {
    label, today, resetAt: ready.resetAt, badgeAvailable: available && ready.badgeAvailable,
    badgeJustEarned, badgeEarned: earnedMonths.includes(label), earnedMonths, daily: dailyQuestChecks(today,byDay.get(today) ?? new Set()),
    points, pointsTarget: MONTHLY_QUEST_POINTS_TARGET,
    // Already-open clients can render while the new assets deploy and refresh.
    completedDays: 0, required: 8,
  };
}
