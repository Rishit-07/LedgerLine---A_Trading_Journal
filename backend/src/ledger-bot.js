/* Ledger bot: the user's pop setting, and one short process-only note.
   Notes use only the user's own numbers, computed here. They never mention money, tips or predictions. */
import { studentStats } from './mentorship-stats.js';
import { countedTrade } from './trade-count-scope.js';
import { readJson, send } from './http.js';

const BANNED = /profit|loss|p&l|pnl|[$₹€£]|\btips?\b|predict|forecast|\bbuy\b|\bsell\b|\btarget\b|\bwill (rise|fall|go)\b/i;
const FALLBACK = 'Add a trade and write down your plan. Ledger follows the process, not the result.';

/** Pick the note from the account's numbers. Exported so it can be tested without a database. */
export function noteFor(stats) {
  let note;
  const streak = stats?.streak?.current ?? 0;
  const closedDays = stats?.closed_days_30 ?? 0;
  if (closedDays > 0) {
    note = `In the 30 days through today, your journal shows closed trades on ${closedDays} ${closedDays === 1 ? "day" : "days"}.`;
  } else if (streak >= 3) note = `Your current streak is ${streak} days. Steady process.`;
  else if (stats?.enough_data && Number.isFinite(stats.rules_followed_pct)) note = `You kept ${Math.round(stats.rules_followed_pct)}% of your recent rule checks.`;
  else note = FALLBACK;
  return BANNED.test(note) ? FALLBACK : note;
}

export async function closedTradeDays(pool, userId, now) {
  const { rows: [row] } = await pool.query(`
    WITH profile AS (
      SELECT timezone, ($2::timestamptz AT TIME ZONE timezone)::date AS today
      FROM user_profile WHERE user_id=$1
    )
    SELECT count(DISTINCT (t.closed_at AT TIME ZONE p.timezone)::date)::int AS days
    FROM trades t CROSS JOIN profile p
    WHERE t.user_id=$1 AND ${countedTrade}
      AND t.closed_at >= ((p.today - 29)::timestamp AT TIME ZONE p.timezone)
      AND t.closed_at < ((p.today + 1)::timestamp AT TIME ZONE p.timezone)
  `, [userId, now]);
  return row.days;
}

export function createLedgerBotApi(pool, { authenticate, now = () => new Date() }) {
  return async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    try {
      if (request.method === 'PUT') {
        const { error, data } = await readJson(request, 512);
        if (error || typeof data?.pop !== 'boolean') return send(response, error ?? 400, { error: 'Choose on or off.' });
        await pool.query('INSERT INTO ledger_bot_settings(user_id,pop) VALUES($1,$2) ON CONFLICT (user_id) DO UPDATE SET pop=excluded.pop, updated_at=now()', [claims.uid, data.pop]);
        return send(response, 200, { pop: data.pop });
      }
      const { rows: [row] } = await pool.query('SELECT pop FROM ledger_bot_settings WHERE user_id=$1', [claims.uid]);
      const wantsNote = new URL(request.url, 'http://localhost').searchParams.get('note') === '1';
      let note = null;
      if (wantsNote) {
        const days = await closedTradeDays(pool, claims.uid, now());
        note = noteFor(days ? { closed_days_30: days } : await studentStats(pool, claims.uid, { level1: true }));
      }
      send(response, 200, { pop: row?.pop ?? true, note });
    } catch (e) {
      console.error('Ledger bot request failed (' + (e.code ?? 'unknown') + ').');
      send(response, 503, { error: 'Ledger is unavailable right now.' });
    }
  };
}
