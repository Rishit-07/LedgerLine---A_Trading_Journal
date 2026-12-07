import { countedTrade } from './trade-count-scope.js';

export const MONTHLY_QUEST_BADGE = 'monthly-quest';
export const MONTHLY_QUEST_REQUIRED = 3;
export const MONTHLY_GOALS = { days: 8, reviews: 12, ruleChecks: 8, friends: 40 };

export function monthlyGoals(stats) {
  const progress = {
    days: stats.mine,
    reviews: stats.reviews,
    ruleChecks: stats.ruleChecks,
    friends: stats.mine + stats.friends,
  };
  return Object.entries(MONTHLY_GOALS).map(([key, target]) => ({
    key, target, current: progress[key], complete: progress[key] >= target,
  }));
}

/** Current month's real review and rule-check activity, plus the existing Friends quest. */
export async function monthlyQuest(db, uid, today, timezone) {
  const label = today.slice(0, 7);
  const { rows: [m] } = await db.query(`
    WITH bounds AS (
      SELECT date_trunc('month',$2::date)::date AS first, $2::date AS today
    ), participants AS (
      SELECT $1::text AS id
      UNION
      SELECT CASE WHEN user_id=$1 THEN friend_user_id ELSE user_id END
      FROM streak_friends WHERE $1 IN (user_id,friend_user_id) AND status='active'
    ), reviewed AS (
      SELECT t.id FROM trades t CROSS JOIN bounds b
      WHERE t.user_id=$1 AND t.closed_at IS NOT NULL AND ${countedTrade}
        AND t.reviewed_at >= (b.first::timestamp AT TIME ZONE $3)
        AND t.reviewed_at < ((b.today + 1)::timestamp AT TIME ZONE $3)
    )
    SELECT
      count(*) FILTER (WHERE d.user_id=$1)::int AS mine,
      count(*) FILTER (WHERE d.user_id<>$1)::int AS friends,
      (SELECT count(*)::int - 1 FROM participants) AS "friendCount",
      (SELECT count(*)::int FROM reviewed) AS reviews,
      (SELECT count(*)::int FROM reviewed r
        WHERE EXISTS (SELECT 1 FROM trade_checks c WHERE c.user_id=$1 AND c.trade_id=r.id)) AS "ruleChecks",
      (to_regclass('streak_monthly_badges') IS NOT NULL AND
        EXISTS (SELECT 1 FROM badge_catalog WHERE key=$4)) AS "badgeAvailable"
    FROM participants p JOIN streak_days d ON d.user_id=p.id CROSS JOIN bounds b
    WHERE d.day BETWEEN b.first AND b.today AND d.kind IN ('trade','review')
  `, [uid, today, timezone, MONTHLY_QUEST_BADGE]);
  const goals = monthlyGoals(m);
  const completed = goals.filter((goal) => goal.complete).length;
  let earnedMonths = [];
  if (m.badgeAvailable) {
    if (completed >= MONTHLY_QUEST_REQUIRED) {
      // The month and permanent shelf entry unlock atomically; repeat requests are no-ops.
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
    total: m.mine + m.friends, target: MONTHLY_GOALS.friends, label, mine: m.mine, friends: m.friends,
    friendCount: m.friendCount, badgeAvailable: m.badgeAvailable, badgeEarned: earnedMonths.includes(label),
    earnedMonths, goals, completed, required: MONTHLY_QUEST_REQUIRED,
  };
}
