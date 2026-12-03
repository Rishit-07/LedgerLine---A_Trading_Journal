// Club-only aggregates. Never include post bodies, trading records or member identifiers from any other club.
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const allowedDays = new Set(['7', '30', 'all']);
const topLimit = 100;
const millisecondsPerDay = 86_400_000;

function requireField(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export async function clubLeaderboard(query, uid, clubId, days = '30', now = new Date()) {
  requireField(typeof clubId === 'string' && uuid.test(clubId), 'Choose a club.');
  requireField(allowedDays.has(days), 'Choose 7 days, 30 days, or all time.');
  const end = new Date(now);
  if (!Number.isFinite(end.getTime())) throw new TypeError('Invalid leaderboard date.');
  const start = days === 'all' ? null : new Date(end.getTime() - Number(days) * millisecondsPerDay);

  // Verify membership and collect the standings on the same database snapshot. The final SELECT
  // always returns one row so a denied viewer can never be mistaken for an empty leaderboard.
  const [result] = await query(`WITH viewer_club AS MATERIALIZED (
    SELECT club_id FROM club_members WHERE user_id=$2 AND club_id=$1
  ), roster AS MATERIALIZED (
    SELECT m.user_id FROM club_members m JOIN viewer_club c USING(club_id)
  ), discussions AS MATERIALIZED (
    SELECT p.id,p.author_id,p.created_at FROM club_posts p JOIN viewer_club c USING(club_id)
    WHERE p.kind='discussion' AND p.created_at<=$4::timestamptz
  ), discussion_totals AS (
    SELECT d.author_id AS uid,count(*)::int AS posts FROM discussions d
    JOIN roster m ON m.user_id=d.author_id
    WHERE ($3::timestamptz IS NULL OR d.created_at>=$3) GROUP BY d.author_id
  ), reply_totals AS (
    SELECT r.user_id AS uid,count(*)::int AS replies FROM club_replies r
    JOIN discussions d ON d.id=r.topic_id AND d.author_id<>r.user_id
    JOIN roster m ON m.user_id=r.user_id
    WHERE r.created_at<=$4 AND ($3::timestamptz IS NULL OR r.created_at>=$3) GROUP BY r.user_id
  ), scores AS (
    SELECT coalesce(p.uid,r.uid) AS uid,coalesce(p.posts,0)::int AS posts,coalesce(r.replies,0)::int AS replies,
      (3*coalesce(p.posts,0)::bigint+coalesce(r.replies,0)) AS points
    FROM discussion_totals p FULL JOIN reply_totals r USING(uid)
  ), ranked AS (
    SELECT s.*,coalesce(nullif(btrim(p.display_name),''),'Member') AS name,
      rank() OVER (ORDER BY s.points DESC)::int AS rank,
      row_number() OVER (ORDER BY s.points DESC, lower(coalesce(nullif(btrim(p.display_name),''),'Member')),s.uid)::int AS pos
    FROM scores s LEFT JOIN user_profile p ON p.user_id=s.uid
  ), visible AS (
    SELECT r.uid,r.pos,json_build_object('rank',r.rank,'uid',r.uid,'name',r.name,'avatar',encode(p.profile_picture,'base64'),
      'points',r.points,'posts',r.posts,'replies',r.replies,'you',r.uid=$2,'portfolioSlug',portfolio.slug::text) AS entry
    FROM ranked r LEFT JOIN user_profile p ON p.user_id=r.uid
    LEFT JOIN portfolios portfolio ON portfolio.user_id=r.uid AND portfolio.visibility='public'
    WHERE r.pos<=$5 OR r.uid=$2
  )
  SELECT EXISTS(SELECT 1 FROM viewer_club) AS allowed, (SELECT count(*)::int FROM roster) AS "memberCount",
    (SELECT count(*)::int FROM ranked) AS "activeCount",
    coalesce((SELECT json_agg(entry ORDER BY pos) FROM visible WHERE pos<=$5),'[]'::json) AS entries,
    (SELECT entry FROM visible WHERE uid=$2) AS viewer`, [clubId, uid, start, end, topLimit]);

  requireField(result?.allowed, 'Join this club to view its leaderboard.', 403);
  const { memberCount, activeCount, entries, viewer } = result;
  return { days, entries, memberCount, activeCount, viewer, limit: topLimit };
}
