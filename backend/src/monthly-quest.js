import { countedTrade } from './trade-count-scope.js';

export const MONTHLY_QUEST_BADGE = 'monthly-quest';
export const MONTHLY_QUEST_REQUIRED = 8;

export function dailyQuestChecks(reviewed, ruleChecks) {
  return [
    { key: 'review', current: Number(reviewed > 0), target: 1, complete: reviewed > 0 },
    { key: 'ruleChecks', current: Number(ruleChecks > 0), target: 1, complete: ruleChecks > 0 },
  ];
}

/** Daily checklist activity is attributed to the closed trade's local review date. */
export async function monthlyQuest(db, uid, today, timezone) {
  const label = today.slice(0, 7);
  const { rows: [m] } = await db.query(`
    WITH bounds AS (
      SELECT date_trunc('month',$2::date)::date AS first, $2::date AS today
    ), daily AS (
      SELECT (t.reviewed_at AT TIME ZONE $3)::date AS day, count(*)::int AS reviewed,
        count(*) FILTER (WHERE EXISTS (
          SELECT 1 FROM trade_checks c WHERE c.user_id=$1 AND c.trade_id=t.id
        ))::int AS checked
      FROM trades t CROSS JOIN bounds b
      WHERE t.user_id=$1 AND t.closed_at IS NOT NULL AND ${countedTrade}
        AND t.reviewed_at >= (b.first::timestamp AT TIME ZONE $3)
        AND t.reviewed_at < ((b.today + 1)::timestamp AT TIME ZONE $3)
      GROUP BY 1
    )
    SELECT
      (SELECT count(*)::int FROM daily WHERE checked>0) AS "completedDays",
      coalesce((SELECT reviewed FROM daily WHERE day=$2::date),0) AS reviewed,
      coalesce((SELECT checked FROM daily WHERE day=$2::date),0) AS checked,
      (to_regclass('streak_monthly_badges') IS NOT NULL AND
        EXISTS (SELECT 1 FROM badge_catalog WHERE key=$4)) AS "badgeAvailable"
  `, [uid, today, timezone, MONTHLY_QUEST_BADGE]);
  let earnedMonths = [];
  if (m.badgeAvailable) {
    if (m.completedDays >= MONTHLY_QUEST_REQUIRED) {
      // Record the month and permanent shelf entry together; preserve existing awards.
      await db.query(`
        WITH achievement AS (
          INSERT INTO streak_monthly_badges (user_id, month_start)
          VALUES ($1,$2::date) ON CONFLICT (user_id,month_start) DO NOTHING
        )
        INSERT INTO badges_earned (user_id,badge_key) VALUES ($1,$3)
        ON CONFLICT (user_id,badge_key) DO NOTHING
      `, [uid, label + '-01', MONTHLY_QUEST_BADGE]);
    }
    const { rows } = await db.query(`
      SELECT to_char(month_start,'YYYY-MM') AS month FROM streak_monthly_badges
      WHERE user_id=$1 ORDER BY month_start DESC LIMIT 12
    `, [uid]);
    earnedMonths = rows.map((row) => row.month);
  }
  return {
    label, today, badgeAvailable: m.badgeAvailable, badgeEarned: earnedMonths.includes(label),
    earnedMonths, daily: dailyQuestChecks(m.reviewed, m.checked),
    completedDays: m.completedDays, required: MONTHLY_QUEST_REQUIRED,
  };
}
