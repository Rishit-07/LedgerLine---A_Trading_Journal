import { localDay } from './streak-logic.js';
import { isMarketClosed, preferredExchanges } from './streak-store.js';
import { notify } from './notifications.js';

const PAGE_SIZE = 100;
const PAGES_PER_SWEEP = 4;
const sweepCursors = new WeakMap();

/** Journal reminders and active-streak warnings are events on the same dispatcher as other
    notifications. Never put trade details or account results in their messages. */
export async function runNotificationReminders(pool, now = new Date(), create = notify) {
  const holidayCache = new Map();
  let cursor = sweepCursors.get(pool) ?? null;
  for (let page = 0; page < PAGES_PER_SWEEP; page++) {
    const { rows } = await pool.query(`
    SELECT p.user_id,p.timezone,p.markets,p.streak_exchanges AS exchanges,d.day::text,
      (p.streak_reminder_time IS NOT NULL AND p.streak_reminder_time <= d.local_time::time
       AND NOT EXISTS (SELECT 1 FROM streak_reminders_sent r WHERE r.user_id=p.user_id AND r.day=d.day)) AS journal,
      (coalesce(s.current,0)>0 AND d.local_time::time >= time '21:30'
       AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id=p.user_id AND n.dedupe_key='streak-risk:' || (d.day::text))) AS at_risk
    FROM user_profile p LEFT JOIN streak_state s USING(user_id)
    CROSS JOIN LATERAL (SELECT ($1::timestamptz AT TIME ZONE p.timezone) AS local_time,
      ($1::timestamptz AT TIME ZONE p.timezone)::date AS day) d
    LEFT JOIN notification_prefs j ON j.user_id=p.user_id AND j.kind='journal_reminder'
    LEFT JOIN notification_prefs r ON r.user_id=p.user_id AND r.kind='streak_risk'
    WHERE ($2::text IS NULL OR p.user_id > $2) AND p.onboarded_at IS NOT NULL AND (
      (p.streak_reminder_time <= d.local_time::time AND (coalesce(j.in_app,true) OR coalesce(j.email,true) OR j.push)
       AND NOT EXISTS (SELECT 1 FROM streak_reminders_sent f WHERE f.user_id=p.user_id AND f.day=d.day))
      OR (coalesce(s.current,0)>0 AND d.local_time::time >= time '21:30'
       AND (coalesce(r.in_app,true) OR r.email OR r.push)
       AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id=p.user_id AND n.dedupe_key='streak-risk:' || (d.day::text))))
    AND NOT EXISTS (SELECT 1 FROM streak_days f WHERE f.user_id=p.user_id AND f.day=d.day)
    AND NOT EXISTS (SELECT 1 FROM trades t WHERE t.user_id=p.user_id AND (
      t.opened_at >= (d.day::timestamp AT TIME ZONE p.timezone) AND t.opened_at < ((d.day+1)::timestamp AT TIME ZONE p.timezone)
      OR t.reviewed_at >= (d.day::timestamp AT TIME ZONE p.timezone) AND t.reviewed_at < ((d.day+1)::timestamp AT TIME ZONE p.timezone)))
    AND NOT EXISTS (SELECT 1 FROM journal_entries j WHERE j.user_id=p.user_id AND j.date=d.day AND j.is_rest_day)
    ORDER BY p.user_id LIMIT ${PAGE_SIZE}`, [now,cursor]);
    // Advance even if this page only contained skipped accounts. At the end, start
    // at the beginning next time so earlier accounts can become eligible later.
    cursor = rows.length === PAGE_SIZE ? rows.at(-1).user_id : null;
    if (cursor === null) sweepCursors.delete(pool); else sweepCursors.set(pool,cursor);
    for (const row of rows) {
      const uid = row.user_id;
      const day = localDay(now, row.timezone);
      const exchanges = preferredExchanges(row);
      const weekend = [0,6].includes(new Date(day).getUTCDay());
      let claimed = false;
      try {
        if (!row.markets.includes('crypto')) {
          if (!exchanges.length && weekend) continue;
          const key = JSON.stringify([day,[...exchanges].sort()]);
          if (exchanges.length && !holidayCache.has(key)) {
            const { rows: holidays } = await pool.query(`
              SELECT exchange,day::text,closed,opens_at::text AS "opensAt",closes_at::text AS "closesAt"
              FROM exchange_holidays WHERE exchange=ANY($1::text[]) AND day BETWEEN $2::date-1 AND $2::date+1`, [exchanges,day]);
            holidayCache.set(key,holidays);
          }
          const holidays = holidayCache.get(key) ?? [];
          if (isMarketClosed({ timezone: row.timezone, exchanges, holidays })(day)) continue;
        }
        if (row.journal) {
          // Unique claim is shared by workers, and re-checks any change to the due time.
          const claim = await pool.query(`INSERT INTO streak_reminders_sent(user_id,day)
            SELECT user_id,$2::date FROM user_profile WHERE user_id=$1 AND timezone=$3
              AND streak_reminder_time <= ($4::timestamptz AT TIME ZONE timezone)::time
            ON CONFLICT DO NOTHING`, [uid,day,row.timezone,now]);
          claimed = Boolean(claim.rowCount);
          if (claimed) {
            await create(pool,uid,'journal_reminder',{
              title:'A reminder to journal', body:'Record or review a trade, or note a rest day.', target:'/journal',
              dedupe:'journal-reminder:'+day,createdAt:now,
            });
            claimed=false;
          }
        }
        if (row.at_risk) await create(pool,uid,'streak_risk',{
          title:'Your streak is at risk tonight', body:'Review a trade, or note a rest day before midnight.', target:'/journal',
          dedupe:'streak-risk:'+day,createdAt:now,
        });
      } catch {
        if (claimed) await pool.query('DELETE FROM streak_reminders_sent WHERE user_id=$1 AND day=$2',[uid,day]).catch(()=>{});
        console.error('A scheduled journal notification could not be recorded.');
      }
    }
    if (cursor === null) break;
  }
}
