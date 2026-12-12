import {moderationAccount,moderationDenial} from './account-moderation.js';
import { countedTrade } from './trade-count-scope.js';
/* MetaTrader integration. Two ways in: a saved history report (any plan, limited per month on Free) and an installed read-only bridge
   (Pro). The bridge only sends closed trades, using a token that can be revoked here. Nothing here can place or change an order,
   and no broker password or investor password is ever asked for or stored. */
import { hasPlan, activePlan } from './entitlements.js';
import { FREE_MT_IMPORTS_PER_MONTH } from './billing-config.js';
import { parseReport, toTrade, number, MAX_ROWS } from './metatrader-parse.js';
import { readJson, send } from './http.js';
import { createAccountsApi, ensureAccount, loginOf } from './metatrader-accounts.js';
import {
  createMetaTraderPairing, findPending, hasPairingSchema, hash,
  linkTransaction, newBridgeToken, requireLinkRoom, terminalName,
} from './metatrader-pairing.js';

const fail = (status, error, reason) => { throw Object.assign(new Error(error), { status, reason }); };
const RECENT_TRADES = 7;

export function createMetaTraderApi(pool, { authenticate, now = () => new Date(), plans = { hasPlan, activePlan }, address }) {
  const pairing = createMetaTraderPairing(pool, { now, plans, address });
  const accountsApi = createAccountsApi(pool);
  // Migration 086 may not be applied yet when this code goes live; imports must keep working without it.
  let accountSchema = false;
  const hasAccountSchema = async (db = pool) => accountSchema ||= (await db.query(
    `SELECT to_regclass('broker_accounts') IS NOT NULL AND to_regclass('import_batches') IS NOT NULL
       AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='trades'::regclass AND attname='import_batch_id' AND NOT attisdropped) AS ready`)).rows[0]?.ready === true;
  const one = async (sql, p) => (await pool.query(sql, p)).rows[0];
  const monthStart = () => { const d = now(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };
  const used = async (uid, db = pool) => Number((await db.query('SELECT count(*)::int AS n FROM mt_imported WHERE user_id=$1 AND imported_at>=$2', [uid, monthStart()])).rows[0].n);

  /** Save trades in one transaction. `cap` is how many new trades this call may add (Infinity on a paid plan). */
  async function store(uid, trades, source, cap, firstTradeLink, reportSnapshot, meta = {}) {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,51))', [uid]);
      const room = cap === Infinity ? Infinity : Math.max(0, FREE_MT_IMPORTS_PER_MONTH - await used(uid, db));
      if (trades.some(t => t.result === null)) {
        const { rows: [schema] } = await db.query(`SELECT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conrelid='trades'::regclass AND conname='trades_result_or_mt_import'
        ) AS ready`);
        if (!schema?.ready) fail(503, 'Saving trades without an R result is temporarily unavailable. Try this import again shortly.');
      }
      const hasBrokerData = trades.some(t => t.brokerDetails);
      const brokerDetailsAvailable = !hasBrokerData || (await db.query(`SELECT EXISTS (
        SELECT 1 FROM pg_attribute WHERE attrelid='trades'::regclass AND attname='broker_details' AND NOT attisdropped
      ) AS ready`)).rows[0]?.ready === true;
      if (meta.dealCsv && !brokerDetailsAvailable)
        fail(503, 'MT5 deal history cannot be saved until broker details are available.');
      if (meta.dealCsv && trades.length) {
        // Claiming the position ref below prevents concurrent CSV/live copies.
        // Also reject conflicting reuse of a previously saved deal ID for this
        // account, even when the later file supplies a different position ID.
        const owners = Object.fromEntries(trades.flatMap(t => t.brokerDetails.mt5Deals.map(d => [d.dealId,t.ref])));
        const {rows:[conflict]} = await db.query(`SELECT 1 FROM mt_imported i
          JOIN trades t ON t.user_id=i.user_id AND t.id=i.trade_id
          CROSS JOIN LATERAL jsonb_array_elements(coalesce(t.broker_details->'mt5Deals','[]'::jsonb)) d
          WHERE i.user_id=$1 AND starts_with(i.ref,$2) AND $3::jsonb ? (d->>'dealId')
            AND $3::jsonb->>(d->>'dealId') <> i.ref LIMIT 1`, [uid,`mt:${meta.who.account}:`,JSON.stringify(owners)]);
        if (conflict) fail(409, 'A deal ID in this CSV belongs to a different saved position on the same account. Check the export before retrying.');
      }
      let imported = 0, duplicates = 0, limited = 0, withoutR = 0, enriched = 0;
      const withAccounts = await hasAccountSchema(db);
      const accountOf = new Map(), batchOf = new Map(), tally = new Map();
      const count = (login) => tally.get(login) ?? tally.set(login, { total: 0, added: 0 }).get(login);
      for (const t of trades) count(loginOf(t.ref)).total++;
      /** The account and batch this trade is filed under, created on the first new trade for that account. */
      const filing = async (t) => {
        const login = loginOf(t.ref), known = meta.who?.account === login;
        if (!accountOf.has(login)) accountOf.set(login, await ensureAccount(db, uid, login, {
          currency: t.brokerDetails?.currency ?? (known ? meta.who.currency : null), offsetMinutes: meta.offsetMinutes ?? null,
          accountName: known ? meta.who.accountName : null, company: known ? meta.who.company : null }));
        const account = accountOf.get(login);
        if (!batchOf.has(login)) {
          const today = now().toISOString().slice(0, 10);
          const rolling = source === 'live' ? (await db.query(
            `SELECT id FROM import_batches WHERE user_id=$1 AND broker_account_id=$2 AND source='live' AND undone_at IS NULL
               AND (link_id IS NOT DISTINCT FROM $3) AND created_at >= $4::date AND created_at < ($4::date + 1)`,
            [uid, account.id, meta.linkId ?? null, today])).rows[0] : null;
          batchOf.set(login, rolling ? { id: rolling.id, existing: true } : { id: (await db.query(
            `INSERT INTO import_batches(user_id,broker_account_id,link_id,source,filename,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
            [uid, account.id, meta.linkId ?? null, source, meta.filename ? String(meta.filename).slice(0, 120) : null, now()])).rows[0].id });
        }
        return { accountId: account.id, batchId: batchOf.get(login).id, login };
      };
      const stored = [];
      const recentTrades = [];
      for (const t of trades) {
        // A known-account report can identify a previously imported copy of
        // that same row. Repair only its key, never merge/delete journal rows.
        if (source === 'report' && t.legacyReportRef && t.qty != null) {
          await db.query(`WITH moved AS (
            UPDATE mt_imported i SET ref=$3
            FROM trades t
            WHERE i.user_id=$1 AND i.ref=$2 AND i.source='report'
            AND t.user_id=i.user_id AND t.id=i.trade_id AND t.broker_ref=i.ref
            AND t.symbol=$4 AND t.side=$5 AND t.opened_at=$6 AND t.closed_at=$7
            AND t.qty=$8 AND t.entry=$9 AND t.exit=$10
            AND NOT EXISTS (SELECT 1 FROM mt_imported WHERE user_id=$1 AND ref=$3)
            RETURNING i.trade_id
          )
          UPDATE trades SET broker_ref=$3 FROM moved WHERE user_id=$1 AND id=moved.trade_id`,
          [uid, t.legacyReportRef, t.ref, t.symbol, t.side, t.openedAt, t.closedAt, t.qty, t.entry, t.exit]);
        }
        const claim = await db.query('INSERT INTO mt_imported(user_id,ref,source,imported_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING ref', [uid, t.ref, source, now()]);
        if (!claim.rows.length) {
          duplicates++;
          if (t.brokerDetails && brokerDetailsAvailable) {
            const { rowCount } = await db.query(`UPDATE trades t SET broker_details=$3::jsonb || coalesce(t.broker_details,'{}'::jsonb)
              FROM mt_imported i WHERE i.user_id=$1 AND i.ref=$2 AND t.user_id=i.user_id AND t.id=i.trade_id
              AND t.broker_ref=i.ref AND t.symbol=$4 AND t.side=$5 AND t.opened_at=$6 AND t.closed_at=$7
              AND (NOT $8::boolean OR (t.qty=round($9::numeric,8) AND t.entry=round($10::numeric,8) AND t.exit=round($11::numeric,8)))
              AND (t.broker_details->>'currency' IS NULL OR $3::jsonb->>'currency' IS NULL OR t.broker_details->>'currency'=$3::jsonb->>'currency')
              AND t.broker_details IS DISTINCT FROM ($3::jsonb || coalesce(t.broker_details,'{}'::jsonb))`,
            [uid, t.ref, t.brokerDetails, t.symbol, t.side, t.openedAt, t.closedAt, !!meta.dealCsv, t.qty, t.entry, t.exit]);
            enriched += rowCount || 0;
          }
          continue;
        }
        // Same account, symbol, side, size and both prices, closing within 14 hours: this is a copy of a trade
        // already saved under another key (an older import, or a report read on a different clock). Count it once.
        if (t.qty != null) {
          const twin = await db.query(`SELECT 1 FROM trades x WHERE x.user_id=$1 AND x.broker_ref LIKE $2 AND x.broker_ref<>$3 AND x.symbol=$4 AND x.side=$5
            AND x.qty=round($6::numeric,8) AND x.entry=round($7::numeric,8) AND x.exit=round($8::numeric,8)
            AND abs(extract(epoch FROM x.closed_at-$9::timestamptz))<50400 LIMIT 1`,
            [uid, t.ref.slice(0, t.ref.lastIndexOf(':') + 1) + '%', t.ref, t.symbol, t.side, t.qty, t.entry, t.exit, t.closedAt]);
          if (twin.rows.length) { await db.query('DELETE FROM mt_imported WHERE user_id=$1 AND ref=$2', [uid, t.ref]); duplicates++; continue; }
        }
        if (imported >= room) { limited++; await db.query('DELETE FROM mt_imported WHERE user_id=$1 AND ref=$2', [uid, t.ref]); continue; }
        const { rows: [trade] } = await db.query(
          `INSERT INTO trades(user_id,opened_at,closed_at,market,symbol,side,qty,entry,exit,stop,target,fees,r_multiple,broker_ref)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          [uid, t.openedAt, t.closedAt, t.market, t.symbol, t.side, t.qty, t.entry, t.exit, t.stop, t.target, t.fees, t.result, t.ref]);
        await db.query('UPDATE mt_imported SET trade_id=$3 WHERE user_id=$1 AND ref=$2', [uid, t.ref, trade.id]);
        if (t.brokerDetails && brokerDetailsAvailable) {
          await db.query('UPDATE trades SET broker_details=$3 WHERE user_id=$1 AND id=$2', [uid, trade.id, t.brokerDetails]);
        }
        if (withAccounts) {
          const f = await filing(t);
          await db.query('UPDATE trades SET broker_account_id=$3, import_batch_id=$4 WHERE user_id=$1 AND id=$2', [uid, trade.id, f.accountId, f.batchId]);
          count(f.login).added++;
        }
        imported++; if (t.result === null) withoutR++; stored.push(t.market);
        if (source === 'report') {
          recentTrades.push({ symbol: t.symbol, side: t.side, closedAt: t.closedAt, result: t.result, ...(t.brokerDetails && brokerDetailsAvailable ? {brokerDetails:t.brokerDetails} : {}) });
          if (recentTrades.length > RECENT_TRADES) recentTrades.shift();
        }
      }
      for (const [login, b] of batchOf) {
        const c = count(login);
        await db.query(`UPDATE import_batches SET rows_total = rows_total + $2, rows_new = rows_new + $3, rows_skipped = rows_skipped + $4 WHERE id=$1`,
          [b.id, c.total, c.added, c.total - c.added]);
      }
      // Imported trades must not vanish behind the "My markets" filter: add any market they used to the profile.
      if (imported) await db.query(`UPDATE user_profile SET markets = ARRAY(SELECT DISTINCT m FROM unnest(markets || $2::text[]) AS m ORDER BY m)
        WHERE user_id=$1 AND NOT (markets @> $2::text[])`, [uid, [...new Set(stored)]]);
      // Count only a trade committed by this terminal, not a report, duplicate, or heartbeat.
      if (imported && firstTradeLink) await db.query(
        'UPDATE mt_links SET first_trade_imported_at=$2 WHERE id=$1 AND first_trade_imported_at IS NULL',
        [firstTradeLink, now()],
      );
      let statementSaved = false;
      if (source === 'report' && reportSnapshot !== undefined && !limited && imported + duplicates === trades.length) {
        // A statement total is not a journal result. Only save report metadata
        // for a complete import, never from the live terminal or preview.
        const {rows:[schema]}=await db.query(`SELECT EXISTS (
          SELECT 1 FROM pg_attribute WHERE attrelid='user_profile'::regclass
          AND attname='mt_statement_net' AND NOT attisdropped
        ) AS ready`);
        if (schema?.ready) {
          const saved = reportSnapshot ? {...reportSnapshot, importedAt:now().toISOString(), accountLogins:[...tally.keys()]} : null;
          const result = await db.query('UPDATE user_profile SET mt_statement_net=$2 WHERE user_id=$1', [uid,saved]);
          statementSaved = Boolean(saved && result.rowCount);
        }
      }
      await db.query('COMMIT');
      return { imported, duplicates, limited, withoutR, enriched, brokerDetailsAvailable, accountsAdded: [...accountOf.keys()], ...(source === 'report' ? { recentTrades, statementSaved } : {}) };
    } catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; } finally { db.release(); }
  }

  async function status(uid, includeRecent = false) {
    const { plan } = await plans.activePlan(pool, uid, now());
    // Read optional fields without breaking existing terminals or report imports before migration 082.
    const links = (await pool.query(
      `SELECT l.id,l.label,l.platform,l.created_at AS "createdAt",l.last_seen_at AS "lastSeenAt",
         (to_jsonb(l)->>'paired_at')::timestamptz AS "pairedAt",
         (to_jsonb(l)->>'first_trade_imported_at')::timestamptz AS "firstTradeImportedAt"
       FROM mt_links l WHERE l.user_id=$1 AND l.revoked_at IS NULL ORDER BY l.created_at`, [uid],
    )).rows;
    const live = plan !== 'free';
    const recentLiveTrades = includeRecent && live && links.length ? (await pool.query(
      `SELECT t.id::text AS id, t.symbol, t.side, t.closed_at AS "closedAt", t.r_multiple AS result, to_jsonb(t)->'broker_details' AS "brokerDetails"
       FROM mt_imported i JOIN trades t ON t.id=i.trade_id AND t.user_id=i.user_id
       WHERE i.user_id=$1 AND i.source='live' AND i.imported_at>=$2 AND ${countedTrade}
       ORDER BY i.imported_at DESC, i.trade_id DESC LIMIT $3`,
      [uid, new Date(now().getTime() - 10 * 60_000), RECENT_TRADES],
    )).rows.reverse() : [];
    const withAccounts = await hasAccountSchema();
    if (withAccounts && links.length) {
      const counts = new Map((await pool.query(`SELECT b.link_id::text AS id, count(t.id)::int AS n FROM import_batches b
        JOIN trades t ON t.import_batch_id=b.id AND t.user_id=b.user_id WHERE b.user_id=$1 AND ${countedTrade} AND b.link_id IS NOT NULL AND b.undone_at IS NULL GROUP BY b.link_id`, [uid])).rows.map(r => [r.id, r.n]));
      for (const l of links) l.trades = counts.get(String(l.id)) ?? 0;
    }
    return { plan, live, pairingAvailable: await hasPairingSchema(pool), limit: live ? null : FREE_MT_IMPORTS_PER_MONTH, used: await used(uid), links,
      accountsAvailable: withAccounts, ...(withAccounts ? await accountsApi.list(uid) : {}),
      ...(includeRecent ? { recentLiveTrades } : {}) };
  }

  /** Pure read of a file: whose it says it is, its dates, its rows. Never touches the database or the plan (the free report view uses it). */
  function previewReport(_uid, data) {
    // Rows use the file's printed clock; first and last times use the offset sent, so a wrong offset is easy to spot.
    const parsed = parseReport(data.text, 0, { includeStatement: true });
    if (parsed.error) fail(400, parsed.error);
    const raw = data.offsetMinutes === undefined || data.offsetMinutes === '' ? 0 : Number(data.offsetMinutes);
    const offset = Number.isInteger(raw) && Math.abs(raw) <= 840 ? raw : 0;
    const adjusted = offset && parsed.dealCsv ? parseReport(data.text, offset).trades : parsed.trades;
    const real = (ms) => new Date(ms - (parsed.dealCsv ? 0 : offset) * 60_000).toISOString();
    const opens = adjusted.map(t => t.openedAt.getTime()), closes = adjusted.map(t => t.closedAt.getTime());
    return {
      found: parsed.found,
      ...(parsed.dealCsv ? {dealCsv:true,hasEmbeddedOffset:parsed.hasEmbeddedOffset} : {}),
      statement: parsed.statement,
      skippedCount: parsed.skipped.length,
      symbols: [...new Set(parsed.trades.map(t => t.symbol))].slice(0, 12),
      firstTradeAt: opens.length ? real(Math.min(...opens)) : null,
      lastTradeAt: closes.length ? real(Math.max(...closes)) : null,
      ...(data.summaryOnly === true ? {} : { trades: parsed.trades.map(t => ({
        openedAt: t.openedAt.toISOString().slice(0, 19),
        closedAt: t.closedAt.toISOString().slice(0, 19),
        symbol: t.symbol, side: t.side, qty: t.qty, entry: t.entry, exit: t.exit,
        currency: t.brokerDetails?.currency ?? null, profit: t.brokerDetails?.profit ?? null,
      })) }),
    };
  }

  /** One account, one way in: live sync or report files, never both at once. */
  async function accountWays(uid, login) {
    if (!login || login === 'unknown' || !await hasAccountSchema()) return { liveConnected: false, reportOnly: false };
    const like = 'mt:' + login + ':%';
    const liveConnected = Boolean(await one(`SELECT 1 FROM mt_links WHERE user_id=$1 AND revoked_at IS NULL AND account_login=$2 LIMIT 1`, [uid, login]));
    const counts = (await one(`SELECT count(*) FILTER (WHERE source='report')::int AS report, count(*) FILTER (WHERE source='live')::int AS live
      FROM mt_imported WHERE user_id=$1 AND ref LIKE $2`, [uid, like]));
    return { liveConnected, reportOnly: Number(counts.report) > 0 && Number(counts.live) === 0 };
  }
  const LIVE_BLOCKS_REPORT = 'This account is connected for live sync, so its trades arrive on their own. To import a report for it instead, disconnect it in Settings first.';
  const REPORT_BLOCKS_LIVE = 'This account was imported from report files. To connect it for live sync, first clear that history in Settings (Data and privacy), then connect again. Mixing both is how trades get doubled.';

  /** Before saving: is this a known account, and how much of the file is already in the journal? */
  async function importCheck(uid, data) {
    const parsed = parseReport(data.text, 'auto');
    if (parsed.error) fail(400, parsed.error);
    const who = parsed.who ?? {}, login = who.account || 'unknown';
    const withAccounts = await hasAccountSchema();
    const known = withAccounts ? (await one(`SELECT id::text AS id, account_label AS label, kind, server_utc_offset_minutes AS "offsetMinutes"
      FROM broker_accounts WHERE user_id=$1 AND login=$2 AND archived_at IS NULL`, [uid, login])) : null;
    const connected = withAccounts ? (await pool.query(`SELECT login, account_label AS label FROM broker_accounts
      WHERE user_id=$1 AND archived_at IS NULL AND login<>'unknown' ORDER BY created_at`, [uid])).rows : [];
    const refs = parsed.trades.map(t => t.ref);
    const alreadyImported = refs.length ? Number((await one('SELECT count(*)::int AS n FROM mt_imported WHERE user_id=$1 AND ref = ANY($2)', [uid, refs])).n) : 0;
    const ways = await accountWays(uid, login);
    return { blocked: ways.liveConnected ? LIVE_BLOCKS_REPORT : null,
      account: { login, name: who.accountName || null, company: who.company || null, currency: who.currency || null },
      known: Boolean(known), label: known?.label ?? null, kind: known?.kind ?? 'unknown', connected, alreadyImported,
      newTrades: Math.max(0, parsed.trades.length - alreadyImported), skippedCount: parsed.skipped.length,
      symbols: [...new Set(parsed.trades.map(t => t.symbol))].slice(0, 12),
      firstTradeAt: parsed.trades.length ? new Date(Math.min(...parsed.trades.map(t => t.openedAt.getTime()))).toISOString() : null,
      lastTradeAt: parsed.trades.length ? new Date(Math.max(...parsed.trades.map(t => t.closedAt.getTime()))).toISOString() : null,
      ...(data.includeSample === true && !ways.liveConnected ? {
        sampleTrades: parsed.trades.slice(0, 5).map(({symbol,side,closedAt}) => ({symbol,side,closedAt:closedAt.toISOString()})),
      } : {}),
      timeModel: parsed.timeModel };
  }

  async function importReport(uid, data) {
    // A report can be edited by anyone and may belong to somebody else's account, so saving needs an explicit yes.
    if (data.confirmOwnership !== true) fail(400, 'Confirm that this is your account and these are your trades.');
    const explicit = !(data.offsetMinutes === undefined || data.offsetMinutes === '');
    // The broker's clock is detected from the file; a fixed offset is only accepted when a caller sends one explicitly.
    const offset = explicit ? Number(data.offsetMinutes) : 'auto';
    if (explicit && (!Number.isInteger(offset) || Math.abs(offset) > 14 * 60 || offset % 15)) fail(400, 'That time zone offset is not valid.');
    const parsed = parseReport(data.text, offset, { includeStatement: true });
    if (parsed.error) fail(400, parsed.error);
    if ((await accountWays(uid, parsed.who?.account)).liveConnected) fail(409, LIVE_BLOCKS_REPORT);
    const paid = await plans.hasPlan(pool, uid, 'pro', now());
    const statement = parsed.statement;
    const snapshot = parsed.dealCsv || parsed.skipped.length ? undefined : Number.isFinite(statement?.netProfit)
      ? {currency:statement.currency, netProfit:statement.netProfit} : null;
    const result = await store(uid, parsed.trades, 'report', paid ? Infinity : 0, null, snapshot,
      { who: parsed.who, filename: data.filename, offsetMinutes: explicit && !parsed.hasEmbeddedOffset ? offset : null, dealCsv:parsed.dealCsv });
    const reasons = new Map();
    for (const { reason } of parsed.skipped) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    const skippedReasons = [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
    return { ...result, skippedReasons, skipped: parsed.skipped.slice(0, 50), skippedCount: parsed.skipped.length, found: parsed.found,
      ...(result.limited ? { reason: 'limit', feature: 'Unlimited MetaTrader import' } : {}), ...await status(uid) };
  }

  async function link(uid, data) {
    const label = terminalName(data.label);
    if (!label) fail(400, 'Give this terminal a name, like "My MT5".');
    const platform = data.platform === 'mt4' ? 'mt4' : 'mt5';
    const { token, linkId } = await linkTransaction(pool, uid, async db => {
      const time = now();
      if (!await plans.hasPlan(db, uid, 'pro', time)) fail(403, 'Live sync is part of Pro.', 'needs_plan');
      const pending = await hasPairingSchema(db) && await findPending(db, uid, time);
      await requireLinkRoom(db, uid, pending ? 1 : 0);
      const value = newBridgeToken();
      const { rows: [link] } = await db.query('INSERT INTO mt_links(user_id,label,platform,token_hash) VALUES($1,$2,$3,$4) RETURNING id::text AS id', [uid, label, platform, hash(value)]);
      return { token: value, linkId: link.id };
    });
    return { token, linkId, ...await status(uid) };      // the only time the token is ever shown
  }

  async function revoke(uid, data) {
    const r = await pool.query('UPDATE mt_links SET revoked_at=now() WHERE id::text=$1 AND user_id=$2 AND revoked_at IS NULL', [String(data.id), uid]);
    if (!r.rowCount) fail(404, 'That connection is already gone.');
    // Old trades stay unless the user also asked to remove the ones this connection brought in.
    if (data.deleteTrades === true && await hasAccountSchema()) await accountsApi.inTx(Object.assign(async (db) => {
      const ids = (await db.query(`SELECT t.id FROM trades t JOIN import_batches b ON b.id=t.import_batch_id
        WHERE t.user_id=$1 AND b.link_id::text=$2`, [uid, String(data.id)])).rows.map(x => x.id);
      await accountsApi.removeTrades(db, uid, ids);
      await db.query('UPDATE import_batches SET undone_at=now() WHERE user_id=$1 AND link_id::text=$2', [uid, String(data.id)]);
    }, { uid }));
    return status(uid);
  }

  function expectedFailure(response, e) {
    if (e.retryAfter) response.setHeader('Retry-After', String(e.retryAfter));
    return send(response, e.status, { error: e.message, ...(e.reason ? { reason: e.reason } : {}) });
  }

  const pair = async (request, response) => {
    try {
      return send(response, 200, await pairing.redeem(request, r => readJson(r, 512)));
    } catch (e) {
      request.resume();
      if (e.status) return expectedFailure(response, e);
      console.error('MetaTrader pairing request failed.');
      return send(response, 503, { error: 'MT5 pairing is temporarily unavailable.', reason: 'pairing_unavailable' });
    }
  };

  const handler = async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    try {
      if (request.method === 'GET') return send(response, 200, await status(claims.uid, true));
      const { error, data } = await readJson(request, 2_000_000);
      if (error || !data || typeof data !== 'object') return send(response, error ?? 400, { error: 'Check the details and try again.' });
      const actions = { import: importReport, preview: previewReport, import_check: importCheck, link, revoke, pair_code: pairing.issue, ...accountsApi.actions };
      if (!Object.hasOwn(actions, data.action)) return send(response, 400, { error: 'Unknown action.' });
      return send(response, 200, await actions[data.action](claims.uid, data, request));
    } catch (e) {
      if (e.status) return expectedFailure(response, e);
      console.error('MetaTrader request failed.'); return send(response, 503, { error: 'MetaTrader is temporarily unavailable.' });
    }
  };

  /** Called by the installed bridge, not a browser: bearer token instead of a sign-in. Every failure here is generic so tokens cannot be probed. */
  const ingest = async (request, response) => {
    try {
      const token = /^Bearer (llmt_[A-Za-z0-9_-]{20,80})$/.exec(request.headers.authorization ?? '')?.[1];
      const row = token && await one(`SELECT l.id,l.user_id,(to_jsonb(l)->>'paired_at' IS NOT NULL) AS paired,to_jsonb(l)->>'account_login' AS account_login
        FROM mt_links l WHERE l.token_hash=$1 AND l.revoked_at IS NULL`, [hash(token)]);
      if (!row) return send(response, 401, { error: 'This token is not valid. Create a new one in Settings.' });
      if (moderationDenial(await moderationAccount(pool,row.user_id),'POST','/api/metatrader/ingest')) return send(response,403,{error:'Journal access is restricted.'});
      if (!await plans.hasPlan(pool, row.user_id, 'pro', now())) return send(response, 403, { error: 'Live sync needs an active Pro plan.', reason: 'needs_plan' });
      const { error, data } = await readJson(request, 400_000);
      if (error || !Array.isArray(data?.trades)) return send(response, error ?? 400, { error: 'Send {"trades":[...]}.' });
      if (data.trades.length > 200) return send(response, 413, { error: 'Send at most 200 trades per request.' });
      const account = String(data.account ?? '').replace(/\D/g, '').slice(0, 16);
      // One connection feeds one account. The first account it reports is remembered; a different one is refused.
      if (account && row.account_login && row.account_login !== account) return send(response, 409, {
        error: 'This connection belongs to a different MT5 account. Pair a new connection for this account.', reason: 'account_mismatch' });
      if (account && !row.account_login && (await accountWays(row.user_id, account)).reportOnly) return send(response, 409, { error: REPORT_BLOCKS_LIVE, reason: 'report_imported' });
      if (account && !row.account_login && await hasAccountSchema()) await pool.query('UPDATE mt_links SET account_login=$2 WHERE id=$1 AND account_login IS NULL', [row.id, account]);
      // The bridge sends server-time seconds plus how far the server is from UTC; the offset is taken off here so times are stored as UTC.
      const raw = Number(data.offset_seconds ?? 0);
      const offset = Number.isInteger(raw) && Math.abs(raw) <= 14 * 3600 ? raw : 0;
      const at = (s) => {
        const n = Number(s) - offset;
        if (!Number.isFinite(n) || n < 946684800 || n > 4102444800) return null;
        const d = new Date(n * 1000);
        return Number.isNaN(d.getTime()) ? null : d;
      };
      const parsed = data.trades.map((t) => toTrade({ ticket: String(t.ticket ?? '').replace(/\D/g, '').slice(0, 32), account, symbol: t.symbol, type: String(t.type ?? ''),
        volume: Number(t.volume), openedAt: at(t.open_time), closedAt: at(t.close_time), entry: Number(t.open_price), exit: Number(t.close_price),
        stop: Number(t.sl), target: Number(t.tp), currency: data.currency, commission: number(t.commission),
        profit: number(t.profit), swap: number(t.swap), fee: number(t.fee), tax: number(t.tax) }));
      const result = parsed.length ? await store(row.user_id, parsed.filter((p) => p.trade).map((p) => p.trade), 'live', Infinity, row.paired ? row.id : null, undefined,
        { linkId: row.id, offsetMinutes: data.offset_seconds === undefined ? null : Math.round(offset / 60), who: { account, currency: data.currency } }) : { imported: 0, duplicates: 0, limited: 0 };
      await pool.query('UPDATE mt_links SET last_seen_at=$2 WHERE id=$1', [row.id, now()]);
      return send(response, 200, { ...result, skipped: parsed.filter((p) => p.skip).length });
    } catch { console.error('MetaTrader ingest failed.'); return send(response, 503, { error: 'Try again shortly.' }); }
  };
  return { handler, ingest, pair, status, store, MAX_ROWS };
}
