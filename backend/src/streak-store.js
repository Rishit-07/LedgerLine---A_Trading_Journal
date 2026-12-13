import { battleStrip } from './streak-social.js';
import { monthlyQuest } from './monthly-quest.js';
import { calculateStreak, localDay, scoreBattle, shiftDay, MILESTONE_DAYS, earnedMilestones } from './streak-logic.js';

const milestoneDays = MILESTONE_DAYS;
export const badgeTitles = Object.fromEntries([
  ...milestoneDays.map((days) => ['streak-' + days, days + '-day streak']),
  ['process-cup', 'Process Cup'],
  ['streak-7','First week'],
  ['nine-clean-days','Nine clean days'],
  ['monthly-quest','Monthly Quest'],
]);

export class StreakError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function preferredExchanges(profile) {
  return profile.exchanges ?? (profile.markets.some((market) => ['forex', 'crypto'].includes(market)) ? [] : ['NSE', 'BSE']);
}

export function isMarketClosed({ timezone, exchanges, holidays }) {
  const exceptions = new Map(holidays.map((row) => [row.exchange + row.day, row]));
  return (day) => exchanges.length > 0 && ![-1, 0, 1].some((offset) => {
    const exchangeDay = shiftDay(day, offset);
    const weekday = new Date(exchangeDay).getUTCDay();
    return exchanges.some((exchange) => {
      const session = exceptions.get(exchange + exchangeDay);
      if (session?.closed ?? (weekday === 0 || weekday === 6)) return false;
      // One exchange session can span two local dates outside India.
      return localDay(exchangeDay + 'T' + (session?.opensAt ?? '09:15:00') + '+05:30', timezone) <= day &&
        localDay(exchangeDay + 'T' + (session?.closesAt ?? '15:30:00') + '+05:30', timezone) >= day;
    });
  });
}

export function milestoneHaptic(state, beforeDay, beforeLevel, badges, month) {
  if (month?.badgeJustEarned) return { kind: 'badge', key: 'quest:' + month.label };
  if (badges.length) return { kind: 'badge', key: badges.map((b) => b.key).sort().join('+') };
  if (beforeLevel != null && state.level > beforeLevel) return { kind: 'streak', key: 'level:' + state.level };
  if (!beforeDay && state.todayCounted && ['trade','review','rest'].includes(state.weekReasons[state.todayIndex])) {
    return { kind: 'streak', key: 'day:' + state.today };
  }
  return null;
}

export function createStreakStore(pool, clock = () => new Date()) {
  async function recomputeStreak(userId, mutate, { trackDailyQuest = false } = {}) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const { rows: [profile] } = await db.query(`
        SELECT timezone, markets, streak_exchanges AS exchanges, streak_invite_code AS "inviteCode"
        FROM user_profile WHERE user_id = $1 AND onboarded_at IS NOT NULL FOR UPDATE
      `, [userId]);
      if (!profile) throw new StreakError(409, 'Finish onboarding before using the streak.');
      const now = clock();
      const previousToday = localDay(now, profile.timezone);
      const before = mutate ? (await db.query(`
        SELECT (SELECT kind FROM streak_days WHERE user_id=$1 AND day=$2) AS day,
               (SELECT level FROM streak_state WHERE user_id=$1) AS level
      `, [userId,previousToday])).rows[0] : null;
      const result = await mutate?.(db, profile, now);
      // A preference mutation may change the local date within this transaction.
      const today = localDay(now, profile.timezone);
      const exchanges = preferredExchanges(profile);
      const { rows: activity } = await db.query(`
        WITH trade_activity AS (
          SELECT (t.opened_at AT TIME ZONE $2)::date AS day, rules.checks, rules.kept
          FROM trades t CROSS JOIN LATERAL (
            SELECT count(*) AS checks, count(*) FILTER (WHERE c.kept) AS kept
            FROM trade_checks c WHERE c.user_id = t.user_id AND c.trade_id = t.id
          ) rules WHERE t.user_id = $1
        )
        SELECT day::text, 'trade' AS kind, 0 AS reviews, sum(checks)::int AS checks, sum(kept)::int AS kept
        FROM trade_activity GROUP BY day
        UNION ALL SELECT (reviewed_at AT TIME ZONE $2)::date::text, 'review', count(*)::int, 0, 0
        FROM trades WHERE user_id = $1 AND reviewed_at IS NOT NULL GROUP BY 1
        UNION ALL SELECT date::text, 'rest', 0, 0, 0
        FROM journal_entries WHERE user_id = $1 AND is_rest_day
      `, [userId, profile.timezone]);
      const first = activity.reduce((min, item) => item.day < min ? item.day : min, today);
      const { rows: holidays } = activity.length && exchanges.length ? await db.query(`
        SELECT exchange, day::text, closed, opens_at::text AS "opensAt", closes_at::text AS "closesAt" FROM exchange_holidays
        WHERE exchange = ANY($1) AND day BETWEEN $2::date - 1 AND $3::date + 1
      `, [exchanges, first, today]) : { rows: [] };
      const { days, perfectBest, ...state } = calculateStreak({
        today, activity, isClosed: isMarketClosed({ timezone: profile.timezone, exchanges, holidays }),
      });
      const dates = days.map(({ day }) => day);
      await db.query('DELETE FROM streak_days WHERE user_id = $1 AND NOT (day = ANY($2::date[]))', [userId, dates]);
      await db.query(`
        INSERT INTO streak_days (user_id, day, kind)
        SELECT $1, date, kind FROM unnest($2::date[], $3::text[]) AS counted(date, kind)
        ON CONFLICT (user_id, day) DO UPDATE SET kind = excluded.kind WHERE streak_days.kind <> excluded.kind
      `, [userId, dates, days.map(({ kind }) => kind)]);
      await db.query(`
        INSERT INTO streak_state (user_id, current, best, freezes_available, last_counted_day, level, xp, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (user_id) DO UPDATE SET current=excluded.current, best=excluded.best,
          freezes_available=excluded.freezes_available,last_counted_day=excluded.last_counted_day,
          level=excluded.level,xp=excluded.xp,updated_at=excluded.updated_at
      `, [userId, state.current, state.best, state.freezes, state.lastCountedDay, state.level, state.xp, now]);
      const { rows: [{ n: activeDays }] } = await db.query("SELECT count(*)::int AS n FROM streak_days WHERE user_id = $1 AND kind IN ('trade','review')", [userId]);
      const unlocks = earnedMilestones(state.best, activeDays).map((threshold) => 'streak-' + threshold);
      if (perfectBest >= 9) unlocks.push('nine-clean-days');
      if (perfectBest >= 30) unlocks.push('process-cup');
      const { rows: earned } = await db.query(`
        INSERT INTO badges_earned (user_id, badge_key)
        SELECT $1, badge FROM unnest($2::text[]) AS available(badge) ON CONFLICT DO NOTHING
        RETURNING badge_key AS key
      `, [userId, unlocks]);
      // Award on save, so the user does not need to visit Friends before the month ends.
      const quest = trackDailyQuest ? await monthlyQuest(db, userId, today, profile.timezone) : null;
      const { rows: badges } = await db.query(`
        SELECT badge_key AS key, earned_at AS "earnedAt", seen_at IS NOT NULL AS seen
        FROM badges_earned WHERE user_id = $1 ORDER BY earned_at, badge_key
      `, [userId]);
      await db.query('COMMIT');
      const pulse = before && previousToday === today && milestoneHaptic({ ...state, today }, before.day, before.level, earned, quest);
      return {
        result, dates,
        streak: { ...state, perfectBest, activeDays, today, timezone: profile.timezone, inviteCode: profile.inviteCode,
          ...(pulse ? { milestoneHaptic: pulse } : {}),
          badges: badges.map((badge) => ({ ...badge, title: badgeTitles[badge.key] ?? badge.key })) },
      };
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  }

  async function settleBattle(battle) {
    const end = shiftDay(battle.startedOn, battle.lengthDays - 1);
    const now = clock();
    if (localDay(now, battle.challengerTimezone) <= shiftDay(end, 2) ||
        localDay(now, battle.opponentTimezone) <= shiftDay(end, 2)) return battle;
    const challenger = await recomputeStreak(battle.challenger);
    const opponent = await recomputeStreak(battle.opponent);
    const a = scoreBattle(challenger.dates, battle.startedOn, battle.lengthDays);
    const b = scoreBattle(opponent.dates, battle.startedOn, battle.lengthDays);
    const winner = a === b ? null : a > b ? battle.challenger : battle.opponent;
    const { rows: [finished] } = await pool.query(`
      UPDATE streak_battles SET status='completed', winner_id=$2
      WHERE id=$1 AND status='active' RETURNING status, winner_id AS winner
    `, [battle.id, winner]);
    return finished ? { ...battle, ...finished } : battle;
  }

  async function listBattles(userId) {
    const { rows } = await pool.query(`
      SELECT b.id::text, b.challenger_id AS challenger, b.opponent_id AS opponent,
        b.started_on::text AS "startedOn", b.length_days AS "lengthDays", b.status, b.winner_id AS winner, b.forfeited_by AS "forfeitedBy",
        a.timezone AS "challengerTimezone", o.timezone AS "opponentTimezone",
        CASE WHEN b.challenger_id=$1 THEN o.display_name ELSE a.display_name END AS name, b.challenger_id=$1 AS outgoing
      FROM streak_battles b JOIN user_profile a ON a.user_id=b.challenger_id
      JOIN user_profile o ON o.user_id=b.opponent_id
      WHERE $1 IN (b.challenger_id,b.opponent_id) ORDER BY b.id DESC LIMIT 50
    `, [userId]);
    const battles = [];
    for (const record of rows) {
      const battle = record.status === 'active' ? await settleBattle(record) : record;
      let mine = null, theirs = null, mineDays = null, theirsDays = null;
      if (battle.status === 'active' || battle.status === 'completed') {   // clean days each person kept inside the battle window
        const days = (dates) => { const set = new Set(dates); let n = 0; for (let o = 0; o < battle.lengthDays; o++) if (set.has(shiftDay(battle.startedOn, o))) n++; return n; };
        const [a, b] = [await recomputeStreak(record.challenger), await recomputeStreak(record.opponent)];
        [mine, theirs] = record.challenger === userId ? [days(a.dates), days(b.dates)] : [days(b.dates), days(a.dates)];
        const strip = (dates, tz) => battleStrip(dates.map((day) => ({ day, kind: 'trade' })), battle.startedOn, battle.lengthDays, localDay(clock(), tz));
        const [sa, sb] = [strip(a.dates, record.challengerTimezone), strip(b.dates, record.opponentTimezone)];
        [mineDays, theirsDays] = record.challenger === userId ? [sa, sb] : [sb, sa];
      }
      battles.push({ id: battle.id, name: battle.name, startedOn: battle.startedOn, lengthDays: battle.lengthDays, mine, theirs,
        mineDays, theirsDays, forfeited: Boolean(record.forfeitedBy) ? (record.forfeitedBy === userId ? 'me' : 'them') : null,
        status: battle.status, outgoing: record.outgoing, result: battle.status !== 'completed' ? null : !battle.winner ? 'tie' : battle.winner === userId ? 'won' : 'lost' });
    }
    return battles;
  }

  return { recomputeStreak, listBattles };
}
