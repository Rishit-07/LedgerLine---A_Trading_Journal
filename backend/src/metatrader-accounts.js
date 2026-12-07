/* Broker accounts and import batches for MetaTrader trades. Every imported trade belongs to one account and one batch,
   so the user can see whose trades they are, filter by account, and undo a single import. Deleting a trade also deletes its
   journal notes and rule checks (ON DELETE CASCADE), so the user is always told how many notes a delete will remove. */
const DELETE_BROKER_CONFIRMATION = 'DELETE ACCOUNT';
const fail = (status, error) => { throw Object.assign(new Error(error), { status }); };
export const KINDS = ['live', 'demo', 'prop', 'unknown'];
export const loginOf = (ref) => { const a = String(ref ?? '').split(':')[1]; return /^\d{1,16}$/.test(a ?? '') ? a : 'unknown'; };

/** Find or create the account for this login. Currency and server offset are filled in once, never overwritten. */
export async function ensureAccount(db, uid, login, { platform = 'mt5', currency = null, offsetMinutes = null, accountName = null, company = null } = {}) {
  const cur = /^[A-Z]{3}$/.test(currency ?? '') ? currency : null;
  const off = Number.isInteger(offsetMinutes) && Math.abs(offsetMinutes) <= 840 ? offsetMinutes : null;
  const { rows: [a] } = await db.query(
    `INSERT INTO broker_accounts(user_id,login,platform,currency,server_utc_offset_minutes,account_label,broker_name)
     VALUES($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (user_id, login) DO UPDATE SET
       currency = coalesce(broker_accounts.currency, EXCLUDED.currency),
       server_utc_offset_minutes = coalesce(broker_accounts.server_utc_offset_minutes, EXCLUDED.server_utc_offset_minutes),
       account_label = coalesce(broker_accounts.account_label, EXCLUDED.account_label),
       broker_name = coalesce(broker_accounts.broker_name, EXCLUDED.broker_name),
       archived_at = NULL
     RETURNING id, login, (xmax = 0) AS created`,
    [uid, login, platform, cur, off, accountName ? String(accountName).slice(0, 60) : null, company ? String(company).slice(0, 80) : null]);
  return a;
}

const countNotes = `(SELECT count(DISTINCT t.id)::int FROM trades t WHERE t.id = ANY(%ids%) AND (
    EXISTS (SELECT 1 FROM journal_entries j WHERE j.user_id=t.user_id AND j.trade_id=t.id)))`;

export function createAccountsApi(pool) {
  const q = async (sql, p, db = pool) => (await db.query(sql, p)).rows;

  async function list(uid) {
    const accounts = await q(`SELECT a.id::text, a.login, a.platform, a.account_label AS label, a.broker_name AS "brokerName", a.currency, a.kind,
        a.server_utc_offset_minutes AS "offsetMinutes", a.created_at AS "createdAt", a.archived_at AS "archivedAt",
        (SELECT count(*)::int FROM trades t WHERE t.broker_account_id=a.id) AS trades,
        (SELECT max(t.closed_at) FROM trades t WHERE t.broker_account_id=a.id) AS "lastTradeAt"
      FROM broker_accounts a WHERE a.user_id=$1 ORDER BY a.archived_at NULLS FIRST, a.created_at`, [uid]);
    const batches = await q(`SELECT b.id::text, b.source, b.filename, b.rows_total AS "rowsTotal", b.rows_new AS "rowsNew", b.rows_skipped AS "rowsSkipped",
        b.created_at AS "createdAt", b.undone_at AS "undoneAt", a.login AS "accountLogin", a.account_label AS "accountLabel",
        (SELECT count(*)::int FROM trades t WHERE t.import_batch_id=b.id) AS trades
      FROM import_batches b LEFT JOIN broker_accounts a ON a.id=b.broker_account_id
      WHERE b.user_id=$1 AND b.undone_at IS NULL ORDER BY b.created_at DESC LIMIT 30`, [uid]);
    return { accounts, batches };
  }

  /** What an account or batch delete would remove, so the confirmation can say it plainly. */
  async function impact(uid, where, id, db = pool) {
    const col = where === 'account' ? 'broker_account_id' : 'import_batch_id';
    const ids = (await q(`SELECT id FROM trades WHERE user_id=$1 AND ${col}=$2`, [uid, id], db)).map(r => r.id);
    if (!ids.length) return { trades: 0, withNotes: 0, ids };
    const [{ n }] = await q(`SELECT count(DISTINCT trade_id)::int AS n FROM journal_entries WHERE user_id=$1 AND trade_id = ANY($2)`, [uid, ids], db);
    return { trades: ids.length, withNotes: n, ids };
  }

  async function removeTrades(db, uid, ids) {
    if (!ids.length) return;
    await db.query('DELETE FROM mt_imported WHERE user_id=$1 AND trade_id = ANY($2)', [uid, ids]);   // frees the key so the trade can be imported again later
    await db.query('DELETE FROM trades WHERE user_id=$1 AND id = ANY($2)', [uid, ids]);
  }

  // A saved report total is a separate cached display value, not the sum of journal rows.
  async function clearStatementFor(db,uid,login){
    const {rows:[schema]}=await db.query(`SELECT EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid='user_profile'::regclass
        AND attname='mt_statement_net' AND NOT attisdropped
    ) AS ready`);
    if(!schema?.ready)return;
    await db.query(`UPDATE user_profile SET mt_statement_net=NULL WHERE user_id=$1 AND mt_statement_net IS NOT NULL
      AND (jsonb_typeof(mt_statement_net->'accountLogins') IS DISTINCT FROM 'array'
        OR mt_statement_net->'accountLogins' ? $2 OR $2 IS NULL)`, [uid,login]);
  }

  async function inTx(fn) {
    const db = await pool.connect();
    try { await db.query('BEGIN'); await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,51))', [fn.uid]); const r = await fn(db); await db.query('COMMIT'); return r; }
    catch (e) { await db.query('ROLLBACK').catch(() => {}); throw e; } finally { db.release(); }
  }

  const actions = {
    async account_update(uid, d) {
      const sets = [], v = [uid, String(d.id)];
      if (d.label !== undefined) { const l = String(d.label).trim(); if (l.length > 60) fail(400, 'Use 60 characters or fewer for the name.'); sets.push(`account_label=$${v.push(l || null)}`); }
      if (d.kind !== undefined) { if (!KINDS.includes(d.kind)) fail(400, 'Choose live, demo, prop or unknown.'); sets.push(`kind=$${v.push(d.kind)}`); }
      if (d.archived !== undefined) sets.push(`archived_at=${d.archived ? 'now()' : 'NULL'}`);
      if (!sets.length) fail(400, 'Nothing to change.');
      const r = await pool.query(`UPDATE broker_accounts SET ${sets.join(',')} WHERE user_id=$1 AND id::text=$2`, v);
      if (!r.rowCount) fail(404, 'That account was not found.');
      return list(uid);
    },
    async account_delete_preview(uid, d) {
      const a = (await q('SELECT id, login, account_label FROM broker_accounts WHERE user_id=$1 AND id::text=$2', [uid, String(d.id)]))[0];
      if (!a) fail(404, 'That account was not found.');
      const { trades, withNotes } = await impact(uid, 'account', a.id);
      return { trades, withNotes, confirmationPhrase: DELETE_BROKER_CONFIRMATION, confirmName: a.account_label || a.login };
    },
    async account_delete(uid, d) {
      return inTx(Object.assign(async (db) => {
        const a = (await q('SELECT id, login, account_label FROM broker_accounts WHERE user_id=$1 AND id::text=$2', [uid, String(d.id)], db))[0];
        if (!a) fail(404, 'That account was not found.');
        const confirmed = d.confirmation !== undefined ? d.confirmation === DELETE_BROKER_CONFIRMATION
          : String(d.confirmName ?? '').trim() === (a.account_label || a.login);
        if (!confirmed) fail(400, 'Type ' + DELETE_BROKER_CONFIRMATION + ' to confirm.');
        const { ids, trades } = await impact(uid, 'account', a.id, db);
        await removeTrades(db, uid, ids);
        await db.query('DELETE FROM import_batches WHERE user_id=$1 AND broker_account_id=$2', [uid, a.id]);
        await db.query('DELETE FROM broker_accounts WHERE user_id=$1 AND id=$2', [uid,a.id]);
        await clearStatementFor(db,uid,a.login);
        return { removed: trades };
      }, { uid }));
    },
    async batch_delete_preview(uid, d) {
      const b = (await q('SELECT id, filename FROM import_batches WHERE user_id=$1 AND id::text=$2 AND undone_at IS NULL', [uid, String(d.id)]))[0];
      if (!b) fail(404, 'That import was not found.');
      const { trades, withNotes } = await impact(uid, 'batch', b.id);
      return { trades, withNotes };
    },
    async batch_delete(uid, d) {
      return inTx(Object.assign(async (db) => {
        const b = (await q('SELECT b.id,b.source,a.login FROM import_batches b LEFT JOIN broker_accounts a ON a.id=b.broker_account_id AND a.user_id=b.user_id WHERE b.user_id=$1 AND b.id::text=$2 AND b.undone_at IS NULL', [uid, String(d.id)], db))[0];
        if (!b) fail(404, 'That import was not found.');
        const { ids, trades } = await impact(uid, 'batch', b.id, db);
        await removeTrades(db, uid, ids);
        await db.query('UPDATE import_batches SET undone_at=now() WHERE id=$1', [b.id]);
        if (b.source==='report') await clearStatementFor(db,uid,b.login);
        return { removed: trades };
      }, { uid }));
    },
  };
  return { list, actions, removeTrades, impact, inTx };
}
