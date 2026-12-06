#!/usr/bin/env node
/* Admin cleanup for MetaTrader-imported trades. Dry run unless --apply is given.
   Usage: DATABASE_URL=... node scripts/delete-imported-trades.js --user <firebase uid> [--account <MT5 login>] [--source report|live] [--symbol XAUUSD]
          [--apply --reason "why this is being removed"]
   --user is required. Take a Neon branch snapshot before running with --apply. Deleting a trade also deletes its journal notes and rule checks. */
import pg from 'pg';
import { parseArgs } from 'node:util';

const { values: a } = parseArgs({ options: { user: { type: 'string' }, account: { type: 'string' }, source: { type: 'string' }, symbol: { type: 'string' },
  apply: { type: 'boolean', default: false }, reason: { type: 'string' } } });
const die = (m) => { console.error(m); process.exit(1); };
if (!a.user) die('Refusing to run without --user <firebase uid>.');
if (a.source && !['report', 'live'].includes(a.source)) die('--source must be report or live.');
if (a.account && !/^\d{1,16}$/.test(a.account)) die('--account must be the MT5 account number.');
if (a.apply && (a.reason ?? '').trim().length < 10) die('A real run needs --reason with at least 10 characters.');
if (!process.env.DATABASE_URL) die('Set DATABASE_URL.');

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const where = ['i.user_id=$1'], params = [a.user];
if (a.account) where.push(`i.ref LIKE $${params.push('mt:' + a.account + ':%')}`);
if (a.source) where.push(`i.source=$${params.push(a.source)}`);
if (a.symbol) where.push(`upper(t.symbol)=$${params.push(a.symbol.toUpperCase())}`);
const from = `FROM mt_imported i JOIN trades t ON t.user_id=i.user_id AND t.id=i.trade_id WHERE ${where.join(' AND ')}`;

const db = await pool.connect();
try {
  const groups = (await db.query(`SELECT t.symbol, i.source, split_part(i.ref,':',2) AS account, count(*)::int AS trades,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM journal_entries j WHERE j.user_id=t.user_id AND j.trade_id=t.id))::int AS with_notes
    ${from} GROUP BY 1,2,3 ORDER BY 4 DESC`, params)).rows;
  const total = groups.reduce((n, g) => n + g.trades, 0), notes = groups.reduce((n, g) => n + g.with_notes, 0);
  console.table(groups);
  console.log(`${total} trades match (${notes} have journal notes that would be deleted with them).`);
  if (!a.apply) { console.log('Dry run: nothing changed. Add --apply --reason "..." to delete.'); process.exit(0); }
  if (!total) { console.log('Nothing to delete.'); process.exit(0); }
  await db.query('BEGIN');
  const ids = (await db.query(`SELECT t.id ${from}`, params)).rows.map(r => r.id);
  await db.query('DELETE FROM mt_imported WHERE user_id=$1 AND trade_id = ANY($2)', [a.user, ids]);
  await db.query('DELETE FROM trades WHERE user_id=$1 AND id = ANY($2)', [a.user, ids]);
  await db.query(`INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES('script:delete-imported-trades','delete_imported_trades',$1,$2)`,
    [a.user, JSON.stringify({ reason: a.reason.trim(), account: a.account ?? null, source: a.source ?? null, symbol: a.symbol ?? null, removed: total, withNotes: notes, groups })]);
  await db.query('COMMIT');
  console.log(`Deleted ${total} trades and wrote one audit-log row.`);
} catch (e) { await db.query('ROLLBACK').catch(() => {}); die('Failed, nothing was changed: ' + e.message); }
finally { db.release(); await pool.end(); }
