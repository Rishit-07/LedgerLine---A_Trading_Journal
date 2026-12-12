import { PORTFOLIO_BIO_MAX, portfolioBioLength } from '../../src/config/portfolio-bio.mjs';
import { manualCashValue } from './manual-trade-cash.js';
import { countedTrade } from './trade-count-scope.js';
import {setupFields,setupColors,portfolioGroups,portfolioSetups} from '../../src/config/portfolio.js';
import {createCandleLookup} from './replay-candles.js';
import { configuredCoach, askCoach, checkCoachScope, isReviewUnavailable } from './coach.js';
import { communityApi } from './community.js';
import { readJson, send } from './http.js';
import { activePlan } from './entitlements.js';
import { runAi, replayInput, replayJournalNotes, mistakeInput, REPLAY_PROMPT, MISTAKE_PROMPT } from './ai-tools.js';
import { FEATURE_NAMES } from './billing-config.js';
import { usedSql, monthStart, featureWindowStart, featureResetAt, limitFor, tokenState, emptyMessage, walletAllowance, recordTokens } from './usage-limits.js';
import { imageRequestLimit, prepareScreenshot, tradeScreenshots } from './trade-screenshots.js';

const tradeId = /^[1-9]\d{0,17}$/;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const today = "(now() AT TIME ZONE 'Asia/Kolkata')::date";
const string = (value, max, required = false) => typeof value === 'string' && value.length <= max && (!required || value.trim());
const numeric = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

const profile = `SELECT display_name AS "displayName", markets, p.timezone, risk_per_trade_pct::float AS "riskPerTrade",
  daily_loss_limit_r AS "dailyLossLimit", max_trades_per_day AS "maxTrades",
  coalesce(s.current,0) AS streak, coalesce(s.best,0) AS best, coalesce(s.level,1) AS level
  FROM user_profile p LEFT JOIN streak_state s ON s.user_id=p.user_id WHERE p.user_id=$1 AND p.onboarded_at IS NOT NULL`;

const trades = `SELECT t.id::text, t.symbol, t.market, t.side, t.setup, t.opened_at AS "openedAt",
  t.closed_at AS "closedAt", t.r_multiple::float AS result, t.entry::float, t.exit::float, t.stop::float, t.target::float,
  t.reviewed_at IS NOT NULL AS reviewed, checks.total AS checks, checks.kept,
  coalesce(j.note,'') AS note
  FROM trades t LEFT JOIN LATERAL (
    SELECT count(*)::int AS total, count(*) FILTER (WHERE kept)::int AS kept
    FROM trade_checks WHERE user_id=$1 AND trade_id=t.id
  ) checks ON true LEFT JOIN LATERAL (
    SELECT note FROM journal_entries WHERE user_id=$1 AND trade_id=t.id AND btrim(note)<>'' ORDER BY id DESC LIMIT 1
  ) j ON true WHERE t.user_id=$1 ORDER BY t.opened_at DESC, t.id DESC LIMIT 501`;

// History keeps both saved records and their annotations; aggregate reports
// consume only the reviewed canonical record.
const reportTrades = trades.replace('WHERE t.user_id=$1 ORDER BY', 'WHERE t.user_id=$1 AND '+countedTrade+' ORDER BY');

const portfolioFields = 'slug::text, headline, display_name AS "displayName", about, design, sections, visibility';
const portfolioContentLimits = {
  cover:100, location:100, playbookTitle:100, markets:1500, courses:1500,
  tools:1500, rules:1500, books:1500, playbook:1500, lessons:1500, closing:1500,
};
const portfolioStats = `SELECT (SELECT count(*)::int FROM trades WHERE user_id=$1 AND reviewed_at IS NOT NULL) AS reviews,
  (SELECT round(100.0 * count(*) FILTER (WHERE kept) / nullif(count(*),0))::int FROM trade_checks WHERE user_id=$1) AS adherence`;
const fail = (status, message) => Object.assign(new Error(message), { status });
const manualTradeOnly = 'broker_ref IS NULL AND NOT EXISTS (SELECT 1 FROM mt_imported i WHERE i.user_id=trades.user_id AND i.trade_id=trades.id)';
const requireValue = (valid, message) => { if (!valid) throw fail(400, message); };

function validateCandles(candles) {
  if (!Array.isArray(candles) || !candles.length || candles.length > 500) return false;
  let previous = -Infinity;
  for (const row of candles) {
    if (!row || !Number.isFinite(Date.parse(row.at)) || +new Date(row.at) <= previous ||
      ![row.open,row.high,row.low,row.close].every((value) => numeric(value, 0.00000001, 1e12)) ||
      row.high < Math.max(row.open,row.close,row.low) || row.low > Math.min(row.open,row.close)) return false;
    previous = +new Date(row.at);
  }
  return true;
}

export function createWorkspaceApi(pool, authenticate, {coachConfig = configuredCoach(process.env), fetchCoach = fetch, lookupCandles = createCandleLookup(), getMarketNews = async () => []} = {}) {
  const query = async (sql, params) => (await pool.query(sql, params)).rows;
  async function usage(uid, feature) {
    const { plan } = await activePlan(pool, uid);
    const [{ n }] = await query(usedSql[feature], [uid, featureWindowStart(feature)]);
    return { feature: FEATURE_NAMES[feature], plan, used: n, limit: limitFor(plan, feature), window: feature === 'coach' ? '3 days' : 'month', resetsAt: featureResetAt(feature).toISOString() };
  }
  const aiBusy = new Set();
  // All workspace AI shares a token wallet. Acquire one process-local slot
  // before checking allowance, and release only after usage has been persisted.
  async function withAiSlot(uid, run) {
    if (aiBusy.has(uid)) throw fail(429, 'Your last AI request is still running.');
    aiBusy.add(uid);
    try { return await run(); }
    finally { aiBusy.delete(uid); }
  }
  /** Check the allowance, run the AI, and only then record the run, so a failed call is never charged. */
  async function aiRun(uid, feature, tool, ref, prompt, payload, notes) {
    return withAiSlot(uid, async () => {
      const currentUsage = await spend(uid, feature);
      const fallback = () => ({output:notes(payload), fallback:true, usage:currentUsage});
      if (!coachConfig) {
        if (notes) return fallback();
        throw fail(503, 'AI is not connected.');
      }
      await aiGate(uid);
      const tokens = { tokens: 0 };
      let output;
      try { output = await runAi(coachConfig, fetchCoach, prompt, payload, tokens); }
      catch (e) {
        if (notes && isReviewUnavailable(e)) return fallback();
        throw e;
      }
      if (!output) {
        if (notes) return fallback();
        throw fail(503, 'The AI could not finish that. Please try again.');
      }
      await chargeTokens(uid, tokens.tokens);
      const [row] = await query('INSERT INTO ai_tool_runs(user_id,tool,ref,output) VALUES($1,$2,$3,$4) RETURNING created_at AS "createdAt"', [uid, tool, ref, output]);
      return { output, createdAt: row.createdAt, usage: await usage(uid, feature) };
    });
  }
  const lastRun = async (uid, tool, ref = '') => (await query('SELECT output,created_at AS "createdAt" FROM ai_tool_runs WHERE user_id=$1 AND tool=$2 AND ref=$3 ORDER BY id DESC LIMIT 1', [uid, tool, ref]))[0] ?? null;
  /** Throws a 403 with reason 'limit' when this month's allowance is spent. Free accounts are pointed at Pro; paid accounts are told when it renews. */
  async function spend(uid, feature) {
    const u = await usage(uid, feature);
    const period = feature === 'coach' ? 'every 3 days' : 'this month';
    const resetText = feature === 'coach' ? 'It resets every 3 days.' : 'It resets on the 1st.';
    if (u.used >= u.limit) throw Object.assign(new Error(u.plan === 'free'
      ? `You have used your ${u.limit} free ${FEATURE_NAMES[feature]} uses (${period}). Pro raises it to ${limitFor('pro',feature)}.`
      : `You have reached your ${FEATURE_NAMES[feature]} limit (${period}). ${resetText}`), { status: 403, reason: 'limit', feature: u.feature, plan: u.plan });
    return u;
  }
  const planOf = async (uid) => (await activePlan(pool, uid)).plan;
  const dbq = { query: pool.query.bind(pool) };
  async function coachBalance(uid) {
    const t = await tokenState(dbq, uid, await planOf(uid));
    return { remaining: t.remaining, allowance: t.allowance, window: t.window, resetsAt: t.resetsAt ?? null, retryMinutes: t.retryMinutes ?? null, hour: t.hour ?? null, month: t.month ?? null };
  }
  /** One gate for every AI call: stops when the wallet is empty and says why (day, hour cooldown or month). */
  async function aiGate(uid) {
    const t = await tokenState(dbq, uid, await planOf(uid));
    if (!t.remaining) throw Object.assign(fail(429, emptyMessage(t)), { reason: 'tokens', plan: await planOf(uid) });
  }
  /** After a successful AI answer: take the tokens from the daily wallet (Free) and write the ledger row (everyone). */
  async function chargeTokens(uid, tokens) {
    const plan = await planOf(uid);
    if (plan === 'free') await query('SELECT debit_coach_tokens($1,$2,$3)', [uid, tokens, walletAllowance(plan)]);
    await recordTokens(dbq, uid, tokens);
  }
  const community = communityApi(query);
  const earnedBadges = (uid,sharedOnly=true) => query(`SELECT c.name,c.key,c.category,c.icon_path AS "iconPath",e.earned_at AS "earnedAt",e.portfolio_visible AS shared
          FROM badges_earned e JOIN badge_catalog c ON c.key=e.badge_key
          WHERE e.user_id=$1 AND (NOT $2::boolean OR e.portfolio_visible) ORDER BY e.earned_at DESC`,[uid,sharedOnly]);
  async function sharedSetupStats(uid, sections) {
    if (sections?.setupStats !== true || sections.presentation?.hidden?.includes('playbook')) return [];
    const names = portfolioSetups(sections).map(s=>s.name);
    if (!names.length) return [];
    return query(`WITH selected AS (
        SELECT DISTINCT unnest($2::text[]) AS name
      ), sessions AS (
        SELECT s.name, (t.opened_at AT TIME ZONE p.timezone)::date AS day,
          count(DISTINCT t.id)::int AS logged, count(c.rule_id)::int AS checks,
          count(c.rule_id) FILTER (WHERE c.kept)::int AS kept
        FROM selected s JOIN trades t ON lower(btrim(t.setup))=lower(s.name) AND t.user_id=$1
        JOIN user_profile p ON p.user_id=t.user_id
        LEFT JOIN trade_checks c ON c.user_id=t.user_id AND c.trade_id=t.id
        GROUP BY s.name, day
      ), ranked AS (
        SELECT *, row_number() OVER (PARTITION BY name ORDER BY day DESC) AS recent FROM sessions
      ) SELECT s.name, coalesce(sum(r.logged),0)::int AS logged,
        round(100.0 * sum(r.kept) / nullif(sum(r.checks),0))::int AS adherence,
        coalesce(jsonb_agg(jsonb_build_object('day',r.day,'logged',r.logged,
          'adherence',round(100.0*r.kept/nullif(r.checks,0))) ORDER BY r.day)
          FILTER (WHERE r.recent<=7),'[]'::jsonb) AS sessions
      FROM selected s LEFT JOIN ranked r USING (name) GROUP BY s.name`,[uid,names]);
  }
  const pageLoaders = {
    history: async (uid, params) => {
      // Provenance is only returned to the signed-in owner in private History.
      const historySql = trades.replace('SELECT t.id::text,',
        `SELECT (to_jsonb(t)->'broker_details') AS "brokerDetails", (to_jsonb(t)->'manual_cash') AS "manualCash", (to_jsonb(t)->>'calendar_duplicate_of') AS "duplicateOf",
          (t.broker_ref IS NULL AND mt.ref IS NULL) AS "canEditCash", t.qty::float,
          coalesce(mt.source, CASE WHEN t.broker_ref IS NULL AND t.client_request_id IS NOT NULL THEN 'journal' END) AS "tradeSource",
          mt.imported_at AS "importedAt", t.id::text,`).replace('FROM trades t LEFT JOIN LATERAL (',
        `FROM trades t LEFT JOIN mt_imported mt ON mt.user_id=t.user_id AND mt.ref=t.broker_ref AND mt.trade_id=t.id
          LEFT JOIN LATERAL (`);
      const lookup = params?.get('tradeId');
      if (lookup) {
        requireValue(tradeId.test(lookup),'Choose a valid trade.');
        const [trade] = await query(historySql.replace('WHERE t.user_id=$1 ORDER BY','WHERE t.user_id=$1 AND t.id=$2 ORDER BY'),[uid,lookup]);
        return { trade:trade ?? null };
      }
      const copies = params?.get('copies')==='1';
      const ledger = await query(historySql.replace('WHERE t.user_id=$1 ORDER BY',
        'WHERE t.user_id=$1 AND '+(copies?'NOT ('+countedTrade+')':countedTrade)+' ORDER BY'),[uid]);
      const [copyCount] = await query(`SELECT count(*)::int AS count FROM trades t WHERE t.user_id=$1 AND NOT (${countedTrade})`,[uid]);
      return { trades:ledger.slice(0,500),hasOlder:ledger.length>500,preservedCopies:copyCount?.count ?? 0 };
    },
    replay: async (uid) => ({ usage: await usage(uid,'replay'), trades: (await query(trades, [uid])).filter(({ closedAt }) => closedAt).slice(0, 500) }),
    mistake: async (uid) => ({
      usage: await usage(uid,'mistake'), insight: await lastRun(uid,'mistake_insight'), insightUsage: await usage(uid,'mistake_insight'),
      trades: (await query(trades, [uid])).slice(0, 500),
      mistakes: await query(`SELECT trade_id::text AS "tradeId", kind, note, created_at AS "createdAt"
        FROM mistakes WHERE user_id=$1 ORDER BY created_at DESC LIMIT 500`, [uid]),
    }),
    sizing: async (uid) => ({ preset: (await query('SELECT settings FROM sizing_presets WHERE user_id=$1', [uid]))[0]?.settings ?? null }),
    forecast: async (uid) => ({ instruments:await query(
      'SELECT t.symbol,max(t.opened_at) AS last_used FROM trades t JOIN user_profile p USING(user_id) WHERE t.user_id=$1 AND t.market=ANY(p.markets) GROUP BY t.symbol ORDER BY last_used DESC LIMIT 100',[uid]), forecasts: await query(`SELECT id::text, symbol, direction, category, probability, thesis,
      due_on::text AS "dueOn", resolved_at AS "resolvedAt", outcome FROM forecasts WHERE user_id=$1 ORDER BY id DESC LIMIT 500`, [uid]) }),
    reports: async (uid) => ({ trades: (await query(reportTrades, [uid])).slice(0, 500) }),
    portfolio: async (uid) => {
      const portfolio = (await query('SELECT '+portfolioFields+' FROM portfolios WHERE user_id=$1', [uid]))[0] ?? null;
      return {
      avatar: (await query("SELECT encode(profile_picture,'base64') AS avatar FROM user_profile WHERE user_id=$1",[uid]))[0]?.avatar,
      memberSince: (await query('SELECT onboarded_at FROM user_profile WHERE user_id=$1',[uid]))[0]?.onboarded_at,
      clubCount: (await query('SELECT count(*)::int AS count FROM club_members WHERE user_id=$1',[uid]))[0]?.count,
      portfolio, setupStats:await sharedSetupStats(uid,portfolio?.sections),
      stats: (await query(portfolioStats, [uid]))[0],
      badges: await earnedBadges(uid,false),
      };
    },
    people: community.people,
    coach: async (uid) => ({
      usage: await usage(uid,'coach'),
      tokens:await coachBalance(uid),
      available:Boolean(coachConfig),provider:coachConfig?.provider,
      chats: await query('SELECT id,title,pinned,updated_at AS "updatedAt" FROM coach_chats WHERE user_id=$1 ORDER BY pinned DESC,updated_at DESC,id',[uid]),
    }),
    plan: async (uid) => ({
      rules: await query('SELECT text, hard FROM rules WHERE user_id=$1 AND active ORDER BY position', [uid]),
      trades: (await query(trades,[uid])).filter(({closedAt})=>closedAt).slice(0,100),
    }),
    calendar: async (uid) => {
      const [profile] = await query('SELECT timezone FROM user_profile WHERE user_id=$1',[uid]);
      return { today:new Intl.DateTimeFormat('en-CA',{timeZone:profile?.timezone ?? 'Asia/Kolkata',dateStyle:'short'}).format(new Date()) };
    },
  };

  const writes = {
    history: async (uid, data) => {
      if (data.action === 'cash') {
        requireValue(tradeId.test(data.tradeId ?? '') && Object.hasOwn(data,'manualCash'),'Choose a closed trade and enter a cash amount.');
        const cash = manualCashValue(data.manualCash);
        const [saved] = await query(`UPDATE trades SET manual_cash=$3::jsonb
          WHERE user_id=$1 AND id=$2 AND closed_at IS NOT NULL AND ${manualTradeOnly} AND ($3::jsonb IS NOT NULL OR r_multiple IS NOT NULL)
          RETURNING id::text,manual_cash AS "manualCash"`,[uid,data.tradeId,cash]);
        if (!saved) throw fail(409,'Cash can only be edited on your own closed trades without a broker import. A cash-only trade must keep a cash result.');
        return saved;
      }
      requireValue(data.action === 'close' && tradeId.test(data.tradeId), 'Choose an open trade.');
      const cash = data.manualCash == null ? null : manualCashValue(data.manualCash);
      requireValue((numeric(data.result,-10000,10000) || (data.result == null && !!cash)) &&
        (data.exit == null || numeric(data.exit,0.00000001,1e12)), 'Enter a valid cash or R result and an optional exit price.');
      const image = data.afterScreenshot == null ? null : await prepareScreenshot(data.afterScreenshot);
      const [closed] = await query(`WITH closed AS (UPDATE trades SET closed_at=now(),exit=$3,r_multiple=$4${cash ? ',manual_cash=$6::jsonb' : ''}
        WHERE user_id=$1 AND id=$2 AND closed_at IS NULL ${cash ? 'AND '+manualTradeOnly : ''} RETURNING user_id,id,closed_at
      ), screenshot AS (
        INSERT INTO trade_screenshots(user_id,trade_id,stage,image)
        SELECT user_id,id,'after',$5::bytea FROM closed WHERE $5::bytea IS NOT NULL
        ON CONFLICT (user_id,trade_id,stage) DO UPDATE SET image=excluded.image
      ) SELECT id::text,closed_at AS "closedAt" FROM closed`,
        [uid,data.tradeId,data.exit ?? null,data.result ?? null,image,...(cash ? [cash] : [])]);
      if (!closed) throw fail(409,'This position is already closed or unavailable. Refresh your trades.');
      return closed;
    },
    replay: async (uid, data) => {
      if (data.action === 'ai-review') {
        requireValue(tradeId.test(data.tradeId ?? ''), 'Choose a valid trade.');
        const [t] = await query(`SELECT t.symbol,t.market,t.side,t.setup,t.opened_at AS "openedAt",t.closed_at AS "closedAt",t.entry::float,t.stop::float,t.target::float,t.exit::float,
          t.r_multiple::float AS result,coalesce(r.lesson,'') AS lesson FROM trades t LEFT JOIN trade_replays r ON r.user_id=t.user_id AND r.trade_id=t.id
          WHERE t.user_id=$1 AND t.id=$2 AND t.closed_at IS NOT NULL`, [uid, data.tradeId]);
        if (!t) throw fail(404, 'Closed trade unavailable.');
        const rules = await query(`SELECT rules.text,c.kept FROM trade_checks c JOIN rules ON rules.user_id=c.user_id AND rules.id=c.rule_id WHERE c.user_id=$1 AND c.trade_id=$2 ORDER BY rules.position`, [uid, data.tradeId]);
        return aiRun(uid, 'replay_review', 'replay_review', data.tradeId, REPLAY_PROMPT, replayInput(t, rules), replayJournalNotes);
      }
      if(data.action==='fill-price'){
        const field=data.field;
        requireValue(tradeId.test(data.tradeId ?? '') && ['entry','exit'].includes(field) &&
          numeric(data.price,0.00000001,999999999999),'Enter the price from your execution record.');
        const [saved]=await query(`UPDATE trades SET ${field}=$3
          WHERE user_id=$1 AND id=$2 AND closed_at IS NOT NULL AND ${field} IS NULL
          RETURNING entry::float,exit::float`,[uid,data.tradeId,data.price]);
        if(!saved)throw fail(409,'The price could not be added. Reload the trade to see its current record.');
        return saved;
      }
      if (data.action === 'rule') {
        requireValue(tradeId.test(data.tradeId ?? '') && string(data.lesson,1000,true),'Write a lesson before creating a rule.');
        const [rule] = await query(`INSERT INTO rules (user_id,rule_key,text,hard,position)
          SELECT user_id,'replay:'||id::text,$3,false,least(32767,1+coalesce((SELECT max(position) FROM rules WHERE user_id=$1),-1))
          FROM trades WHERE user_id=$1 AND id=$2 AND closed_at IS NOT NULL
          ON CONFLICT (user_id,rule_key) DO UPDATE SET text=excluded.text,active=true RETURNING id::text`,
        [uid,data.tradeId,data.lesson.trim()]);
        if (!rule) throw fail(404,'Closed trade unavailable.');
        return {rule};
      }
      requireValue(tradeId.test(data.tradeId ?? '') && (data.candles === undefined || validateCandles(data.candles)) &&
        (data.lesson === undefined || string(data.lesson, 1000)) && (data.candles !== undefined || data.lesson !== undefined),
      'Choose a closed trade and enter valid candles or a lesson.');
      const [record] = await query(`WITH replay AS (
        INSERT INTO trade_replays (user_id,trade_id,candles,lesson)
        SELECT user_id,id,coalesce($3::jsonb,'[]'::jsonb),coalesce($4,'') FROM trades WHERE user_id=$1 AND id=$2 AND closed_at IS NOT NULL
        ON CONFLICT (user_id,trade_id) DO UPDATE SET candles=coalesce($3::jsonb,trade_replays.candles),lesson=coalesce($4,trade_replays.lesson)
        RETURNING candles, lesson, user_id, trade_id
      ), journal AS (
        INSERT INTO journal_entries (user_id,trade_id,date,note,tags)
        SELECT user_id,trade_id,${today},lesson,ARRAY['replay'] FROM replay WHERE $4 <> ''
        ON CONFLICT (user_id,trade_id) WHERE tags @> ARRAY['replay']::text[] DO UPDATE SET note=excluded.note
      ) SELECT candles,lesson FROM replay`, [uid, data.tradeId, data.candles === undefined ? null : JSON.stringify(data.candles), data.lesson?.trim() ?? null]);
      if (!record) throw fail(404, 'Closed trade unavailable.');
      return record;
    },
    mistake: async (uid, data) => {
      if (data.action === 'ai-insight') {
        const rows = await query(`SELECT m.kind,m.note,t.r_multiple::float AS result FROM mistakes m JOIN trades t ON t.user_id=m.user_id AND t.id=m.trade_id
          WHERE m.user_id=$1 AND t.closed_at>=now()-interval '90 days' ORDER BY m.created_at DESC LIMIT 300`, [uid]);
        if (rows.length < 3) throw fail(400, 'Log at least 3 mistakes in the last 90 days first, so there is a pattern to read.');
        return aiRun(uid, 'mistake_insight', 'mistake_insight', '', MISTAKE_PROMPT, { habits: mistakeInput(rows) });
      }
      requireValue(tradeId.test(data.tradeId ?? '') && string(data.kind, 50, true) && string(data.note, 500),
        'Choose a trade and enter a mistake to log.');
      if (!(await query('SELECT 1 FROM mistakes WHERE user_id=$1 AND trade_id=$2 AND kind=$3',[uid,data.tradeId,data.kind.trim()])).length) await spend(uid,'mistake');
      const [record] = await query(`INSERT INTO mistakes (user_id,trade_id,kind,note)
        SELECT user_id,id,$3,$4 FROM trades WHERE user_id=$1 AND id=$2 AND closed_at IS NOT NULL
        ON CONFLICT (user_id,trade_id,kind) DO UPDATE SET note=excluded.note
        RETURNING trade_id::text AS "tradeId",kind,note,created_at AS "createdAt"`, [uid, data.tradeId, data.kind.trim(), data.note.trim()]);
      if (!record) throw fail(404, 'Closed trade unavailable.');
      return record;
    },
    sizing: async (uid, data) => {
      const { win, payoff, fraction = .25 } = data;
      requireValue(numeric(win,0,100) && numeric(payoff,0.01,100) && [.25,.5,1].includes(fraction), 'Check your sizing inputs.');
      const preset = { win, payoff, fraction };
      await query(`INSERT INTO sizing_presets (user_id,settings) VALUES ($1,$2)
        ON CONFLICT (user_id) DO UPDATE SET settings=excluded.settings`, [uid, preset]);
      return { preset };
    },
    forecast: async (uid, data) => {
      if (data.action === 'resolve') {
        requireValue(tradeId.test(data.id ?? '') && typeof data.outcome === 'boolean', 'Choose a forecast and an outcome.');
        const [resolved] = await query(`UPDATE forecasts SET outcome=$3,resolved_at=now()
          WHERE user_id=$1 AND id=$2 AND resolved_at IS NULL AND due_on<=${today} RETURNING id`, [uid, data.id, data.outcome]);
        if (!resolved) throw fail(409, 'This forecast can be resolved on or after its review date.');
        return { ok: true };
      }
      const validDate = typeof data.dueOn === 'string' && isoDay.test(data.dueOn) &&
        Number.isFinite(Date.parse(data.dueOn)) && new Date(data.dueOn).toISOString().slice(0,10) === data.dueOn && data.dueOn >= '2000-01-01';
      requireValue(string(data.symbol,48,true) && string(data.thesis,1500,true) && ['up','down','flat'].includes(data.direction) &&
        ['Macro','Earnings','Technical'].includes(data.category) && Number.isInteger(data.probability) && numeric(data.probability,1,99) && validDate,
      'Enter a thesis, probability, and future review date.');
      const [created] = await query(`INSERT INTO forecasts (user_id,symbol,direction,category,probability,thesis,due_on)
        SELECT $1,$2,$3,$4,$5,$6,$7::date WHERE $7::date>${today} RETURNING id`,
      [uid,data.symbol.trim().toUpperCase(),data.direction,data.category,data.probability,data.thesis.trim(),data.dueOn]);
      if (!created) throw fail(400, 'Choose a future review date.');
      return { ok: true };
    },
    portfolio: async (uid, data) => {
      if (data.action==='visibility') {
        requireValue(['private','link','public'].includes(data.visibility) &&
          ['streak','adherence','reviews'].every(key=>typeof data.sections?.[key]==='boolean'),'Choose valid portfolio settings.');
        const sections=Object.fromEntries(['streak','adherence','reviews','photo',...(typeof data.sections.setupStats === 'boolean' ? ['setupStats'] : [])].map(key=>[key,data.sections[key]===true]));
        const [portfolio]=await query(`INSERT INTO portfolios (user_id,visibility,sections,design)
          VALUES ($1,$2,$3,'marginalia') ON CONFLICT (user_id) DO UPDATE SET visibility=excluded.visibility,
            sections=portfolios.sections || excluded.sections
          RETURNING ${portfolioFields}`,[uid,data.visibility,sections]);
        return {portfolio};
      }
      if (typeof data.about === 'string') {
        const { excess, message } = portfolioBioLength(data.about);
        requireValue(!excess, message);
      }
      const validDetails=string(data.headline,120) && string(data.displayName,100) && string(data.about,PORTFOLIO_BIO_MAX) &&
        ['dashboard','marginalia','terracotta'].includes(data.design);
      if(data.action==='customize'){
        requireValue(validDetails,'Choose valid portfolio details.');
        let sections = {};
        if (data.content !== undefined) {
          const fields = Object.entries(portfolioContentLimits);
          requireValue(data.content && fields.every(([key,limit]) => string(data.content[key],limit)),
            'Keep portfolio titles under 100 characters and section text under 1,500 characters.');
          requireValue(data.content.playbook.split(/\r?\n/).filter(line => line.trim()).length <= 5,
            'Add up to five setups with one setup per line.');
          const content = Object.fromEntries(fields.map(([key]) => [key,data.content[key].trim()]));
          sections = {content};
          if (typeof data.setupStats === 'boolean') sections.setupStats = data.setupStats;
        }
        if (data.presentation !== undefined) {
          const p=data.presentation;
          requireValue(p && Array.isArray(p.setups) && p.setups.length<=5 && ['phone','card'].includes(p.frame) &&
            ['marginalia','terracotta','sage','dashboard'].includes(p.theme) &&
            Array.isArray(p.hidden) && p.hidden.every(k=>Object.hasOwn(portfolioGroups,k)),'Choose valid portfolio options.');
          const setups=p.setups.map(item=>{
            requireValue(item && setupFields.every(([key,,max])=>string(item[key],max,key==='name')) &&
              setupColors.includes(item.color) && ['bars','line','columns'].includes(item.chart),'Check the fields for each setup.');
            return {...Object.fromEntries(setupFields.map(([k])=>[k,item[k].trim()])),color:item.color,chart:item.chart};
          });
          sections.presentation={frame:p.frame,theme:p.theme,hidden:[...new Set(p.hidden)],setups};
        }
        const [portfolio]=await query(`INSERT INTO portfolios (user_id,headline,design,display_name,about,sections)
          VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (user_id) DO UPDATE SET headline=excluded.headline,design=excluded.design,
            display_name=excluded.display_name,about=excluded.about,sections=
            (CASE WHEN portfolios.sections ? 'presentation' AND portfolios.design<>excluded.design
              THEN jsonb_set(portfolios.sections,'{presentation,theme}',to_jsonb(excluded.design))
              ELSE portfolios.sections END) || excluded.sections
          RETURNING ${portfolioFields}`,
          [uid,data.headline.trim(),data.design,data.displayName.trim(),data.about.trim(),sections]);
        return {portfolio};
      }
      requireValue(validDetails &&
        ['private','link','public'].includes(data.visibility) && ['streak','adherence','reviews'].every((key) => typeof data.sections?.[key] === 'boolean'),
      'Choose valid portfolio settings.');
      const sections = Object.fromEntries(['streak','adherence','reviews','photo',...(typeof data.sections.setupStats === 'boolean' ? ['setupStats'] : [])].map((key) => [key,data.sections[key]===true]));
      const [portfolio] = await query(`INSERT INTO portfolios (user_id,headline,design,sections,visibility,display_name,about)
        VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (user_id) DO UPDATE SET headline=excluded.headline,design=excluded.design,
          sections=portfolios.sections || excluded.sections,visibility=excluded.visibility,display_name=excluded.display_name,about=excluded.about
        RETURNING ${portfolioFields}`, [uid,data.headline.trim(),data.design,sections,data.visibility,data.displayName.trim(),data.about.trim()]);
      return { portfolio };
    },
    coach: async (uid,data) => {
      requireValue(typeof data.chatId === 'string' && uuid.test(data.chatId),'Choose a valid conversation.');
      if (data.action !== undefined) {
        const params = [uid, data.chatId];
        let sql;
        if (data.action === 'rename') {
          requireValue(string(data.title,80,true),'Enter a chat name of up to 80 characters.');
          params.push(data.title.trim());
          sql = 'UPDATE coach_chats SET title=$3';
        } else if (data.action === 'pin') {
          requireValue(typeof data.pinned === 'boolean','Choose a valid pin setting.');
          params.push(data.pinned);
          sql = 'UPDATE coach_chats SET pinned=$3';
        } else if (data.action === 'delete') {
          sql = 'DELETE FROM coach_chats';
        } else throw fail(400,'Unknown chat action.');
        const [chat] = await query(sql+' WHERE user_id=$1 AND id=$2 RETURNING id,title,pinned,updated_at AS "updatedAt"',params);
        if (!chat) throw fail(404,'Conversation unavailable.');
        return chat;
      }
      if (!coachConfig) throw fail(503,'AI chat is not connected.');
      const rawAttachments = Array.isArray(data.attachments) ? data.attachments.slice(0, 3) : [];
      const attachments = rawAttachments.map((item) => {
        if (!item || typeof item !== 'object') throw fail(400, 'Invalid attachment.');
        const name = string(item.name, 120, true) || 'attachment';
        const type = string(item.type, 100, false) || '';
        if (typeof item.dataUrl === 'string') {
          if (!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(item.dataUrl) || item.dataUrl.length > 2_000_000) {
            throw fail(400, 'Attached image must be a PNG, JPEG, or WebP under 1.5 MB.');
          }
          return { name, type, dataUrl: item.dataUrl };
        }
        if (typeof item.text === 'string') {
          return { name, type, text: item.text.slice(0, 20_000) };
        }
        throw fail(400, 'Unsupported attachment format.');
      });
      const rawQuestion = typeof data.question === 'string' && data.question.trim()
        ? data.question
        : attachments.length ? 'Analyze the attached file(s).' : '';
      requireValue(string(rawQuestion,600,true),'Enter a question of up to 600 characters.');
      return withAiSlot(uid, async () => {
        const { plan } = await spend(uid,'coach');
        const allowance = walletAllowance(plan);
        await aiGate(uid);
        const usage={tokens:0};
        const [existing] = await query('SELECT id FROM coach_chats WHERE user_id=$1 AND id=$2',[uid,data.chatId]);
        if (!existing && data.newChat !== true) throw fail(404,'Conversation unavailable.');
        const history = await query('SELECT question,answer,sources FROM coach_messages WHERE user_id=$1 AND chat_id=$2 ORDER BY id DESC LIMIT 4',[uid,data.chatId]);
        history.reverse();
        await checkCoachScope(coachConfig,rawQuestion,history,fetchCoach,usage);
        const [latest,rules,limits,plans,mistakes,streak,marketNews] = await Promise.all([
          query(trades.replace('LIMIT 501','LIMIT 25'),[uid]),
          query('SELECT text,hard FROM rules WHERE user_id=$1 AND active ORDER BY position LIMIT 30',[uid]),
          query('SELECT markets,risk_per_trade_pct AS "riskPercent",daily_loss_limit_r AS "dailyLossLimitR",max_trades_per_day AS "dailyTradeLimit" FROM user_profile WHERE user_id=$1',[uid]),
          query('SELECT date::text,bias,locked_at IS NOT NULL AS committed FROM plans WHERE user_id=$1 ORDER BY date DESC LIMIT 5',[uid]),
          query('SELECT kind,count(*)::int AS occurrences FROM mistakes WHERE user_id=$1 GROUP BY kind ORDER BY occurrences DESC,kind LIMIT 8',[uid]),
          query('SELECT current,best,level FROM streak_state WHERE user_id=$1',[uid]),
          Promise.race([getMarketNews().catch(()=>[]), new Promise((r)=>setTimeout(()=>r([]),2000))]),
        ]);
        const results = latest.map(({ openedAt, closedAt, symbol, market, side, setup, result, checks, kept, reviewed },index) =>
          ({ reference:index+1, openedAt, closedAt, symbol, market, side, setup, result, checks, kept, reviewed }));
        const answer=await askCoach(coachConfig,rawQuestion.trim(),results,history,fetchCoach,{rules,limits:limits[0],plans,mistakes,streak:streak[0],marketNews},usage,attachments);
        const sources=results.map(({reference,openedAt},index)=>({reference,openedAt,tradeId:latest[index].id}));
        const attachmentNote = attachments.length ? `\n\n[Attached: ${attachments.map((a) => a.name).join(', ')}]` : '';
        const question = rawQuestion.trim() + attachmentNote;
        const title = Array.from(question.replace(/\s+/g,' ')).slice(0,64).join('');
        const [record] = await query(`WITH chat AS (
          ${existing ? 'UPDATE coach_chats SET updated_at=now() WHERE user_id=$1 AND id=$2 AND $3::text IS NOT NULL'
            : 'INSERT INTO coach_chats (user_id,id,title) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING'}
          RETURNING id,title,pinned,updated_at
        ), message AS (
          INSERT INTO coach_messages (user_id,chat_id,question,answer,sources)
          SELECT $1,id,$4,$5,$6 FROM chat RETURNING id,created_at,question,answer,sources
        ), usage AS (INSERT INTO coach_requests(user_id, created_at, legacy_message_id) SELECT $1,created_at,id FROM message)
        SELECT chat.id,chat.title,chat.pinned,chat.updated_at AS "updatedAt",message.question,message.answer,message.sources,
          debit_coach_tokens($1,$7,$8) AS remaining
        FROM chat CROSS JOIN message`,
        [uid,data.chatId,title,question,answer,JSON.stringify(sources),usage.tokens,allowance]);
        if (!record) throw fail(409,'This conversation changed. Reopen it and try again.');
        await recordTokens(dbq,uid,usage.tokens);
        return record;
      });
    },
  };

  return {
    workspace: async (request, response) => {
      const claims = await authenticate(request, response);
      if (!claims) return;
      const params = new URL(request.url, 'http://localhost').searchParams;
      const page = params.get('page');
      try {
        if (page === 'screenshots') return await tradeScreenshots(query,claims.uid,params.get('tradeId'),request,response);
        if (!Object.hasOwn(pageLoaders,page)) return send(response,404,{ error:'Workspace page unavailable.' });
        if (request.method === 'POST') {
          if (!Object.hasOwn(writes,page)) return send(response,405,{ error:'This page does not accept changes.' });
          const { error,data } = await readJson(request,(page === 'history' || page === 'coach') ? imageRequestLimit : 120_000);
          if (error || !data || typeof data !== 'object' || Array.isArray(data)) return send(response,error ?? 400,{ error:'Check the form details.' });
          return send(response,200,await writes[page](claims.uid,data));
        }
        if (page === 'coach' && params.has('chatId')) {
          const chatId = params.get('chatId');
          requireValue(uuid.test(chatId),'Choose a valid conversation.');
          const [chat] = await query('SELECT id FROM coach_chats WHERE user_id=$1 AND id=$2',[claims.uid,chatId]);
          if (!chat) throw fail(404,'Conversation unavailable.');
          const messages = await query('SELECT question,answer,sources FROM coach_messages WHERE user_id=$1 AND chat_id=$2 ORDER BY id',[claims.uid,chatId]);
          return send(response,200,{ messages });
        }
        if (page === 'replay' && params.has('tradeId')) {
          const id = params.get('tradeId');
          requireValue(tradeId.test(id),'Choose a valid trade.');
          const [record] = await query(`SELECT t.id::text,t.symbol,t.market,t.side,t.setup,t.entry::float,t.stop::float,t.exit::float,t.target::float,
            t.r_multiple::float AS result,t.opened_at AS "openedAt",t.closed_at AS "closedAt",coalesce(r.candles,'[]'::jsonb) AS candles, coalesce(r.lesson,'') AS lesson,
            coalesce((SELECT json_agg(json_build_object('text',rules.text,'kept',c.kept) ORDER BY rules.position)
            FROM trade_checks c JOIN rules ON rules.user_id=c.user_id AND rules.id=c.rule_id WHERE c.user_id=$1 AND c.trade_id=$2),'[]') AS rules
            FROM trades t LEFT JOIN trade_replays r ON r.user_id=t.user_id AND r.trade_id=t.id
            WHERE t.user_id=$1 AND t.id=$2 AND t.closed_at IS NOT NULL`, [claims.uid,id]);
          if (!record) throw fail(404,'Closed trade unavailable.');
          await spend(claims.uid,'replay');   // before the paid market-data call, so a user at the limit costs nothing
          if(!record.candles.length) Object.assign(record,await lookupCandles(record));
          else record.candleSource='Imported candles';
          if(record.candles?.length){await query('INSERT INTO billing_replay_usage(user_id) VALUES($1)',[claims.uid]);}
          return send(response,200,{...record,usage:await usage(claims.uid,'replay'),review:await lastRun(claims.uid,'replay_review',id),reviewUsage:await usage(claims.uid,'replay_review')});
        }
        const [account] = await query(profile,[claims.uid]);
        if (!account) throw fail(409,'Finish onboarding first.');
        return send(response,200,{ account,today:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',dateStyle:'short'}).format(new Date()),
          ...await pageLoaders[page](claims.uid, params) });
      } catch (error) {
        if (error.code==='P4201') return send(response,429,{error:'Your AI tokens refill at midnight IST.'});
        if (error.status) return send(response,error.status,{error:error.message,...(error.reason?{reason:error.reason}:{}),...(error.plan?{plan:error.plan}:{}),...(error.feature?{feature:error.feature}:{})});
        console.error('Workspace request failed (' + (error.code ?? 'unknown') + ').');
        return send(response,503,{error:'This workspace is temporarily unavailable.'});
      }
    },
    publicPortfolio: async (request,response) => {
      const slug = new URL(request.url,'http://localhost').searchParams.get('slug');
      if (!uuid.test(slug ?? '')) return send(response,404,{error:'Portfolio unavailable.'});
      try {
        const [record] = await query(`SELECT w.user_id, w.headline,w.about,w.design,w.sections,w.visibility,
          coalesce(nullif(w.display_name,''),p.display_name) AS "displayName",
          coalesce(s.current,0) AS streak,coalesce(s.best,0) AS best,coalesce(s.level,1) AS level,
          CASE WHEN w.sections->>'photo'='true' THEN encode(p.profile_picture,'base64') END AS avatar
          FROM portfolios w JOIN user_profile p ON p.user_id=w.user_id
          LEFT JOIN streak_state s ON s.user_id=w.user_id WHERE w.slug=$1 AND w.visibility<>'private'`,[slug]);
        if (!record) return send(response,404,{error:'Portfolio unavailable.'});
        const { user_id, sections, streak, best, level, ...identity } = record;
        const [stats] = await query(portfolioStats,[user_id]);
        const hidden=new Set(sections.presentation?.hidden ?? []);
        const badges=hidden.has('education') ? [] : await earnedBadges(user_id);
        if (hidden.has('hello')) {identity.about='';identity.avatar=null;}
        for (const key of ['markets','tools','rules','books','playbook','lessons','closing']) {
          if (hidden.has(key) && sections.content) delete sections.content[key];
        }
        if (hidden.has('education') && sections.content) delete sections.content.courses;
        if (hidden.has('playbook')) {
          sections.presentation.setups=[];
          if(sections.content) delete sections.content.playbookTitle;
        }
        const setupStats = await sharedSetupStats(user_id,sections);
        return send(response,200,{...identity,sections,badges,setupStats,stats:{
          ...(!hidden.has('process') && sections.streak ? {streak,best,level} : {}),
          ...(!hidden.has('process') && sections.adherence ? {adherence:stats.adherence} : {}),
          ...(!hidden.has('process') && sections.reviews ? {reviews:stats.reviews} : {}),
        }});
      } catch { return send(response,503,{error:'Portfolio temporarily unavailable.'}); }
    },
  };
}
