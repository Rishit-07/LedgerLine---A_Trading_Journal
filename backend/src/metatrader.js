/* MetaTrader integration. Two ways in: a saved history report (any plan, limited per month on Free) and an installed read-only bridge
   (Pro). The bridge only sends closed trades, using a token that can be revoked here. Nothing here can place or change an order,
   and no broker password or investor password is ever asked for or stored. */
import { hasPlan, activePlan } from './entitlements.js';
import { FREE_MT_IMPORTS_PER_MONTH } from './billing-config.js';
import { parseReport, toTrade, number, MAX_ROWS } from './metatrader-parse.js';
import { readJson, send } from './http.js';
import {
  createMetaTraderPairing, findPending, hasPairingSchema, hash,
  linkTransaction, newBridgeToken, requireLinkRoom, terminalName,
} from './metatrader-pairing.js';

const fail = (status, error, reason) => { throw Object.assign(new Error(error), { status, reason }); };
const RECENT_TRADES = 7;

export function createMetaTraderApi(pool, { authenticate, now = () => new Date(), plans = { hasPlan, activePlan }, address }) {
  const pairing = createMetaTraderPairing(pool, { now, plans, address });
  const one = async (sql, p) => (await pool.query(sql, p)).rows[0];
  const monthStart = () => { const d = now(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };
  const used = async (uid, db = pool) => Number((await db.query('SELECT count(*)::int AS n FROM mt_imported WHERE user_id=$1 AND imported_at>=$2', [uid, monthStart()])).rows[0].n);

  /** Save trades in one transaction. `cap` is how many new trades this call may add (Infinity on a paid plan). */
  async function store(uid, trades, source, cap, firstTradeLink, reportSnapshot) {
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
      let imported = 0, duplicates = 0, limited = 0, withoutR = 0, enriched = 0;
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
              AND (t.broker_details->>'currency' IS NULL OR $3::jsonb->>'currency' IS NULL OR t.broker_details->>'currency'=$3::jsonb->>'currency')
              AND t.broker_details IS DISTINCT FROM ($3::jsonb || coalesce(t.broker_details,'{}'::jsonb))`,
            [uid, t.ref, t.brokerDetails, t.symbol, t.side, t.openedAt, t.closedAt]);
            enriched += rowCount || 0;
          }
          continue;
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
        imported++; if (t.result === null) withoutR++; stored.push(t.market);
        if (source === 'report') {
          recentTrades.push({ symbol: t.symbol, side: t.side, closedAt: t.closedAt, result: t.result });
          if (recentTrades.length > RECENT_TRADES) recentTrades.shift();
        }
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
          const saved = reportSnapshot ? {...reportSnapshot, importedAt:now().toISOString()} : null;
          const result = await db.query('UPDATE user_profile SET mt_statement_net=$2 WHERE user_id=$1', [uid,saved]);
          statementSaved = Boolean(saved && result.rowCount);
        }
      }
      await db.query('COMMIT');
      return { imported, duplicates, limited, withoutR, enriched, brokerDetailsAvailable, ...(source === 'report' ? { recentTrades, statementSaved } : {}) };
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
      `SELECT t.id::text AS id, t.symbol, t.side, t.closed_at AS "closedAt", t.r_multiple AS result
       FROM mt_imported i JOIN trades t ON t.id=i.trade_id AND t.user_id=i.user_id
       WHERE i.user_id=$1 AND i.source='live' AND i.imported_at>=$2
       ORDER BY i.imported_at DESC, i.trade_id DESC LIMIT $3`,
      [uid, new Date(now().getTime() - 10 * 60_000), RECENT_TRADES],
    )).rows.reverse() : [];
    return { plan, live, pairingAvailable: await hasPairingSchema(pool), limit: live ? null : FREE_MT_IMPORTS_PER_MONTH, used: await used(uid), links,
      ...(includeRecent ? { recentLiveTrades } : {}) };
  }

  function previewReport(_uid, data) {
    // This action never reads from or writes to the journal. Use the file’s
    // printed clock for reporting dates; do not guess the broker time zone.
    const parsed = parseReport(data.text, 0, { includeStatement: true });
    if (parsed.error) fail(400, parsed.error);
    return {
      found: parsed.found,
      statement: parsed.statement,
      skippedCount: parsed.skipped.length,
      ...(data.summaryOnly === true ? {} : { trades: parsed.trades.map(t => ({
        openedAt: t.openedAt.toISOString().slice(0, 19),
        closedAt: t.closedAt.toISOString().slice(0, 19),
        symbol: t.symbol, side: t.side, qty: t.qty, entry: t.entry, exit: t.exit,
        currency: t.brokerDetails?.currency ?? null, profit: t.brokerDetails?.profit ?? null,
      })) }),
    };
  }

  async function importReport(uid, data) {
    const offset = data.offsetMinutes === undefined || data.offsetMinutes === '' ? 0 : Number(data.offsetMinutes);
    if (!Number.isInteger(offset) || Math.abs(offset) > 14 * 60 || offset % 15) fail(400, 'Choose your platform’s time zone from the list.');
    const parsed = parseReport(data.text, offset, { includeStatement: true });
    if (parsed.error) fail(400, parsed.error);
    const paid = await plans.hasPlan(pool, uid, 'pro', now());
    const statement = parsed.statement;
    const snapshot = parsed.skipped.length ? undefined : Number.isFinite(statement?.netProfit)
      ? {currency:statement.currency, netProfit:statement.netProfit} : null;
    const result = await store(uid, parsed.trades, 'report', paid ? Infinity : 0, null, snapshot);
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
    const token = await linkTransaction(pool, uid, async db => {
      const time = now();
      if (!await plans.hasPlan(db, uid, 'pro', time)) fail(403, 'Live sync is part of Pro.', 'needs_plan');
      const pending = await hasPairingSchema(db) && await findPending(db, uid, time);
      await requireLinkRoom(db, uid, pending ? 1 : 0);
      const value = newBridgeToken();
      await db.query('INSERT INTO mt_links(user_id,label,platform,token_hash) VALUES($1,$2,$3,$4)', [uid, label, platform, hash(value)]);
      return value;
    });
    return { token, ...await status(uid) };      // the only time the token is ever shown
  }

  async function revoke(uid, data) {
    const r = await pool.query('UPDATE mt_links SET revoked_at=now() WHERE id::text=$1 AND user_id=$2 AND revoked_at IS NULL', [String(data.id), uid]);
    if (!r.rowCount) fail(404, 'That connection is already gone.');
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
      const actions = { import: importReport, preview: previewReport, link, revoke, pair_code: pairing.issue };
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
      const row = token && await one(`SELECT l.id,l.user_id,(to_jsonb(l)->>'paired_at' IS NOT NULL) AS paired
        FROM mt_links l WHERE l.token_hash=$1 AND l.revoked_at IS NULL`, [hash(token)]);
      if (!row) return send(response, 401, { error: 'This token is not valid. Create a new one in Settings.' });
      if (!await plans.hasPlan(pool, row.user_id, 'pro', now())) return send(response, 403, { error: 'Live sync needs an active Pro plan.', reason: 'needs_plan' });
      const { error, data } = await readJson(request, 400_000);
      if (error || !Array.isArray(data?.trades)) return send(response, error ?? 400, { error: 'Send {"trades":[...]}.' });
      if (data.trades.length > 200) return send(response, 413, { error: 'Send at most 200 trades per request.' });
      const account = String(data.account ?? '').replace(/\D/g, '').slice(0, 16);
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
      const result = parsed.length ? await store(row.user_id, parsed.filter((p) => p.trade).map((p) => p.trade), 'live', Infinity, row.paired ? row.id : null) : { imported: 0, duplicates: 0, limited: 0 };
      await pool.query('UPDATE mt_links SET last_seen_at=$2 WHERE id=$1', [row.id, now()]);
      return send(response, 200, { ...result, skipped: parsed.filter((p) => p.skip).length });
    } catch { console.error('MetaTrader ingest failed.'); return send(response, 503, { error: 'Try again shortly.' }); }
  };
  return { handler, ingest, pair, status, store, MAX_ROWS };
}
