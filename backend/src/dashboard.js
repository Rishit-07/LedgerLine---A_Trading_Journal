import { supportsTwoStepWelcome, twoStepWelcomeEligibleSql } from './two-step-welcome.js';
import { mentorDecisionQueued } from './mentor-decisions.js';
import { manualCashValue } from './manual-trade-cash.js';
import { calendarTradeCash } from '../../src/config/trade-cash.js';
import { countedTrade } from './trade-count-scope.js';
import { processScore } from './process-score.js';
import { readJson, send } from './http.js';
import { normalizeTradeTime } from './streak-logic.js';
import { StreakError } from './streak-store.js';
import { imageRequestLimit, prepareScreenshot } from './trade-screenshots.js';

const dayMs = 86_400_000;
const earlier = (day, days) => new Date(Date.parse(day) - days * dayMs).toISOString().slice(0, 10);
const total = (trades) => trades.reduce((sum, trade) => sum + trade.result, 0);
const percent = (a, b) => b ? Math.round(100 * a / b) : null;
const formatters = new Map();
const zoned = (tz) => {
  if (!formatters.has(tz)) formatters.set(tz, {
    weekday: new Intl.DateTimeFormat('en-IN', { weekday: 'long', timeZone: tz }),
    hour: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: tz }),
    label: tz === 'Asia/Kolkata' ? 'IST' : tz.split('/').pop().replaceAll('_', ' '),
  });
  return formatters.get(tz);
};

function groupPerformance(trades, label) {
  const groups = new Map();
  for (const trade of trades) {
    const key = label(trade);
    const group = groups.get(key) ?? { label: key, net: 0, count: 0 };
    group.count++;
    group.net += trade.result;
    groups.set(key, group);
  }
  return [...groups.values()].map(({ label, net, count }) => ({ label, average: net / count, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}


function metrics({ day, trades, maxTrades, forecastBrier, timezone = 'Asia/Kolkata' }) {
  const zone = zoned(timezone);
  const closed = trades.filter((trade) => trade.result !== null);
  const monthClosed = trades.filter((trade) => trade.closedDay?.startsWith(day.slice(0, 7)));
  const month = monthClosed.filter((trade) => trade.result !== null);
  // Reuse the exact in-scope trades and cash records behind the monthly headline.
  const monthlyPnlRows = monthClosed.map(({ symbol, closedDay, result, brokerDetails, manualCash }) => {
    const cash = calendarTradeCash(brokerDetails, manualCash);
    const charges = {};
    if (cash) for (const key of ['commission', 'swap', 'fee', 'tax']) {
      if (Number.isFinite(brokerDetails?.[key])) charges[key] = brokerDetails[key];
    }
    return { symbol, closedDay, result, cash, charges, manual: !brokerDetails && !!cash };
  });
  const brokerTotals = new Map();
  for (const { brokerDetails: broker } of monthClosed) {
    if (!broker?.currency || !Number.isFinite(broker.profit)) continue;
    const group = brokerTotals.get(broker.currency) ?? { currency: broker.currency, profit: 0, count: 0 };
    group.profit += broker.profit;
    group.count++;
    brokerTotals.set(broker.currency, group);
  }
  const recent = closed.filter((trade) => trade.closedDay >= earlier(day, 6));
  const monthlyBooked = month.length ? total(month) : null;
  const checkCount = recent.reduce((sum, trade) => sum + trade.checks, 0);
  const keptCount = recent.reduce((sum, trade) => sum + trade.kept, 0);
  const today = trades.filter((trade) => trade.openedDay === day || trade.closedDay === day);
  const tradeActivity = (trade) => trade.closedAt ?? trade.openedAt;
  const windowStart = earlier(day, 41);
  const recentTrades = trades
    .filter((trade) => (trade.closedDay ?? trade.openedDay) >= windowStart)
    .sort((a, b) => tradeActivity(b).localeCompare(tradeActivity(a)));
  const dailyNet = total(closed.filter((trade) => trade.closedDay === day));
  let equity = 0;
  let peak = 0;
  let drawdown = 0;
  const curve = [...closed].sort((a, b) => a.closedAt.localeCompare(b.closedAt)).map((trade) => {
    equity += trade.result;
    peak = Math.max(peak, equity);
    drawdown = Math.min(drawdown, equity - peak);
    return { date: trade.closedDay, equity };
  });
  const days = Array.from({ length: 35 }, (_, index) => earlier(day, 34 - index));
  const openedByDay = new Map();
  const journalWindow = trades.filter((trade) => trade.openedDay >= windowStart);
  for (const trade of journalWindow) openedByDay.set(trade.openedDay, (openedByDay.get(trade.openedDay) ?? 0) + 1);
  const traderScore = processScore(journalWindow, [...openedByDay.values()], maxTrades, forecastBrier);
  const daily = new Map();
  for (const trade of closed) {
    const group = daily.get(trade.closedDay) ?? [];
    group.push(trade);
    daily.set(trade.closedDay, group);
  }
  const monday = earlier(day, (new Date(day).getUTCDay() + 6) % 7);
  const periods = [
    ['This week', closed.filter((trade) => trade.closedDay >= monday && trade.closedDay <= day)],
    ['This month', month],
  ].map(([label, trades]) => ({
    label, result: trades.length ? total(trades) : null, count: trades.length,
    winRate: percent(trades.filter((trade) => trade.result > 0).length, trades.length),
    adherence: percent(trades.reduce((sum, trade) => sum + trade.kept, 0), trades.reduce((sum, trade) => sum + trade.checks, 0)),
  }));
  return {
    monthlyBooked, monthlyClosedCount: monthClosed.length, monthlyScoredCount: month.length,
    monthlyCash: monthlyPnlRows.flatMap(row => row.cash ? [row.cash] : []),
    monthlyPnlRows,
    monthlyBrokerProfit: [...brokerTotals.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    winRate: percent(recent.filter((trade) => trade.result > 0).length, recent.length),
    average: recent.length ? total(recent) / recent.length : null,
    rulesFollowed: percent(keptCount, checkCount), today: today.map(({ brokerDetails, manualCash, ...t }) => t),
    recentTrades: recentTrades.map(({ brokerDetails, manualCash, ...t }) => t),
    open: trades.filter((trade) => !trade.closedAt), dailyLoss: dailyNet < 0 ? -dailyNet : 0,
    curve, peak, drawdown, periods, traderScore,
    days: days.map((date) => {
      const trades = daily.get(date) ?? [];
      return { date, result: trades.length ? total(trades) : null, count: trades.length };
    }),
    breakdown: {
      setup: groupPerformance(closed, (trade) => trade.setup || 'No setup recorded'),
      weekday: groupPerformance(closed, (trade) => zone.weekday.format(new Date(trade.closedAt))),
      hour: groupPerformance(closed, (trade) => `${zone.hour.format(new Date(trade.closedAt))}:00 ${zone.label}`),
    },
  };
}

export function createDashboardHandler(pool, authenticate, { notifyLossLimit } = {}) {
  return async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    try {
      const { rows: [data] } = await pool.query(`
        WITH today AS (SELECT (now() AT TIME ZONE (SELECT timezone FROM user_profile WHERE user_id=$1))::date AS day),
        visible_trades AS (
          SELECT t.id::text, t.symbol, t.market, t.side, t.stop::float, t.target::float, t.setup,
            (to_jsonb(t)->'broker_details') AS "brokerDetails",(to_jsonb(t)->'manual_cash') AS "manualCash",
            t.r_multiple::float AS result, t.opened_at AS "openedAt", t.closed_at AS "closedAt",
            (t.opened_at AT TIME ZONE (SELECT timezone FROM user_profile WHERE user_id=$1))::date AS "openedDay",
            (t.closed_at AT TIME ZONE (SELECT timezone FROM user_profile WHERE user_id=$1))::date AS "closedDay",
            (t.reviewed_at IS NOT NULL OR EXISTS (SELECT 1 FROM journal_entries j WHERE j.user_id=$1 AND j.trade_id=t.id
              AND (btrim(j.note) <> '' OR j.mood IS NOT NULL OR cardinality(j.tags)>0))) AS journaled,
            (SELECT c.kept FROM trade_checks c JOIN rules r ON r.user_id=c.user_id AND r.id=c.rule_id
             WHERE c.user_id=$1 AND c.trade_id=t.id AND r.rule_key='risk') AS "riskKept",
            (SELECT count(*)::int FROM trade_checks c WHERE c.user_id = $1 AND c.trade_id = t.id) AS checks,
            (SELECT count(*)::int FROM trade_checks c WHERE c.user_id = $1 AND c.trade_id = t.id AND c.kept) AS kept
          FROM trades t CROSS JOIN today
          WHERE t.user_id = $1 AND ${countedTrade} AND (t.closed_at IS NULL OR t.opened_at >= (today.day - 41)::timestamp AT TIME ZONE (SELECT timezone FROM user_profile WHERE user_id=$1)
            OR t.closed_at >= (today.day - 41)::timestamp AT TIME ZONE (SELECT timezone FROM user_profile WHERE user_id=$1))
          ORDER BY t.opened_at DESC
        )
        SELECT today.day::text AS day, p.display_name AS "displayName", p.markets, p.timezone AS "streakTimezone",
          CASE WHEN jsonb_typeof(to_jsonb(p)->'mt_statement_net'->'accountLogins')='array'
            AND EXISTS (SELECT 1 FROM mt_imported i JOIN trades t ON t.user_id=i.user_id AND t.id=i.trade_id
              WHERE i.user_id=$1 AND i.source='report' AND ${countedTrade}
                AND to_jsonb(p)->'mt_statement_net'->'accountLogins' ? split_part(i.ref,':',2))
            THEN (to_jsonb(p)->'mt_statement_net') END AS "latestStatementNet",
          ($2::boolean AND EXISTS (SELECT 1 FROM ledgerline_accounts a
            WHERE a.firebase_uid=p.user_id AND ${twoStepWelcomeEligibleSql})) AS "twoStepWelcomePending",
          p.risk_per_trade_pct::float AS "riskPerTrade",
          coalesce(CASE WHEN plan.locked_at IS NOT NULL THEN (plan.levels->>'maxLoss')::float END,p.daily_loss_limit_r) AS "dailyLossLimit",
          coalesce(CASE WHEN plan.locked_at IS NOT NULL THEN (plan.levels->>'maxTrades')::int END,p.max_trades_per_day) AS "maxTrades", p.broker,
          (SELECT json_build_object('bias', bias, 'locked', locked_at IS NOT NULL)
           FROM plans WHERE user_id = $1 AND date = today.day) AS plan,
          coalesce((SELECT json_agg(json_build_object('id', id::text, 'text', text, 'hard', hard) ORDER BY position)
           FROM rules WHERE user_id = $1 AND active), '[]') AS rules,
          coalesce(s.current,0) AS streak,
          EXISTS (SELECT 1 FROM mentor_verifications v WHERE v.user_id=p.user_id AND ${mentorDecisionQueued('v')}) AS "mentorDecision",
          (SELECT avg(power(probability / 100.0 - CASE WHEN outcome THEN 1 ELSE 0 END, 2))::float
            FROM forecasts WHERE user_id=$1 AND outcome IS NOT NULL AND resolved_at >=
              (today.day - 41)::timestamp AT TIME ZONE (SELECT timezone FROM user_profile WHERE user_id=$1)) AS "forecastBrier",
          coalesce((SELECT json_agg(visible_trades ORDER BY "openedAt" DESC, id DESC) FROM visible_trades), '[]') AS trades
        FROM user_profile p CROSS JOIN today LEFT JOIN streak_state s ON s.user_id=p.user_id
        LEFT JOIN plans plan ON plan.user_id=p.user_id AND plan.date=today.day
        WHERE p.user_id = $1 AND p.onboarded_at IS NOT NULL
      `, [claims.uid, supportsTwoStepWelcome(claims)]);
      if (!data) return send(response, 409, { error: 'Finish onboarding to open Dashboard.' });
      const { trades, forecastBrier, ...profile } = data;
      const summary = metrics({ day: data.day, trades, maxTrades: data.maxTrades, forecastBrier, timezone: data.streakTimezone });
      send(response, 200, { ...profile, ...summary });
      if (typeof notifyLossLimit === 'function' && Number.isFinite(data.dailyLossLimit) && data.dailyLossLimit > 0 &&
          summary.dailyLoss >= data.dailyLossLimit * 0.75) {
        void Promise.resolve().then(() => notifyLossLimit(claims.uid, data.day)).catch(() => {});
      }
    } catch (error) {
      console.error('Could not load the dashboard (' + (error.code ?? 'unknown error') + ').');
      send(response, 503, { error: 'Dashboard is temporarily unavailable.' });
    }
  };
}

export function createTradeHandler(streaks, authenticate) {
  return async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    const { data, error } = await readJson(request, imageRequestLimit);
    const symbol = typeof data?.symbol === 'string' ? data.symbol.trim().toUpperCase() : '';
    const setup = typeof data?.setup === 'string' ? data.setup.trim() : '';
    const mood = data?.mood ?? null;
    const validPrice = (value) => value === null || (Number.isFinite(value) && value >= 0.00000001 && value < 1e12);
    if (error || !/^[A-Z0-9][A-Z0-9 .:/_-]{0,47}$/.test(symbol) || setup.length > 100 ||
      (mood !== null && !['Calm', 'Rushed', 'Fearful', 'Confident'].includes(mood)) ||
      !['long', 'short'].includes(data?.side) || !['stocks', 'options', 'futures', 'forex', 'crypto'].includes(data?.market) ||
      !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(data?.requestId ?? '') ||
      !validPrice(data.stop) || !validPrice(data.target) || !validPrice(data.entry ?? null) ||
      !(data.result === null || (Number.isFinite(data.result) && Math.abs(data.result) <= 10000)) ||
      !Array.isArray(data.kept) || data.kept.some((id) => typeof id !== 'string' || !/^\d{1,18}$/.test(id))) {
      return send(response, error ?? 400, { error: 'Check the trade details and try again.' });
    }
    try {
      const cash=manualCashValue(data.manualCash);
      const before = data.beforeScreenshot == null ? null : await prepareScreenshot(data.beforeScreenshot);
      const { result: receipt, streak } = await streaks.recomputeStreak(claims.uid, async (db, profile, now) => {
        const { rows: [existing] } = await db.query(
          'SELECT opened_at AS "openedAt" FROM trades WHERE user_id=$1 AND client_request_id=$2',
          [claims.uid, data.requestId],
        );
        if (existing) return { openedAt: existing.openedAt, created: false };
        let occurredAt, closedAt;
        try {
          occurredAt=normalizeTradeTime(data.occurredAt,now);
          if(data.closedAt != null) {
            if(data.result===null&&!cash)throw Error('Enter cash P&L or R for a closed trade.');
            closedAt=normalizeTradeTime(data.closedAt,now);
            if(Date.parse(closedAt)<Date.parse(occurredAt))throw Error('Close time cannot be before open time.');
          }
        }
        catch (error) { throw new StreakError(400, error.message); }
        const { rows: [row] } = await db.query(`
          WITH saved AS (
            INSERT INTO trades (user_id, symbol, market, side, r_multiple, stop, target, setup, opened_at, closed_at, client_request_id, entry${cash?', manual_cash':''})
            VALUES ($1,$2,$3,$4,$5::numeric,$6,$7,$8,$12::timestamptz,
              CASE WHEN $5::numeric IS NOT NULL${cash?' OR $16::jsonb IS NOT NULL':''} THEN coalesce($15::timestamptz,$12::timestamptz) END,$9,$13${cash?',$16::jsonb':''})
            RETURNING id, opened_at
          ), checks AS (
            INSERT INTO trade_checks (user_id, trade_id, rule_id, kept)
            SELECT $1, saved.id, rules.id, rules.id::text = ANY($10::text[])
            FROM saved CROSS JOIN rules WHERE rules.user_id = $1 AND rules.active
          ), feeling AS (
            INSERT INTO journal_entries (user_id, trade_id, date, note, mood)
            SELECT $1, id, (opened_at AT TIME ZONE (SELECT timezone FROM user_profile WHERE user_id=$1))::date, '', $11::text
            FROM saved WHERE $11::text IS NOT NULL
          ), screenshot AS (
            INSERT INTO trade_screenshots(user_id,trade_id,stage,image)
            SELECT $1,id,'before',$14::bytea FROM saved WHERE $14::bytea IS NOT NULL
          )
          SELECT opened_at AS "openedAt" FROM saved
        `, [claims.uid, symbol, data.market, data.side, data.result, data.stop, data.target, setup || null, data.requestId, data.kept, mood, occurredAt, data.entry ?? null,before,closedAt??null,...(cash?[cash]:[])]);
        return { openedAt: row.openedAt, created: true };
      });
      send(response, 200, { saved: true, openedAt: receipt.openedAt, streak, ...(data.importReceipt === true ? { created: receipt.created } : {}) });
    } catch (error) {
      if (error instanceof StreakError || error.status === 400) return send(response, error.status, { error: error.message });
      console.error('Could not save the trade (' + (error.code ?? 'unknown error') + ').');
      send(response, 503, { error: 'Your trade could not be saved. Try again.' });
    }
  };
}
