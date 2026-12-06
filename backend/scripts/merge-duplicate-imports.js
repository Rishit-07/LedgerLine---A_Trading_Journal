#!/usr/bin/env node
/* Merges trades that were saved twice, once by live sync and once by a report read on the wrong clock (the report copy
   sits a few hours later). The live copy is kept; blanks on it are filled from the report copy, journal notes move over,
   and the report copy is removed. Dry run unless --apply is given. Take a Neon snapshot before --apply.
   Usage: DATABASE_URL=... node scripts/merge-duplicate-imports.js --user <firebase uid> [--apply --reason "why"] */
import pg from 'pg';
import { parseArgs } from 'node:util';
const { values: a } = parseArgs({ options: { user: { type: 'string' }, apply: { type: 'boolean', default: false }, reason: { type: 'string' } } });
const die = (m) => { console.error(m); process.exit(1); };
if (!a.user || !process.env.DATABASE_URL) die('Need --user and DATABASE_URL.');
if (a.apply && (a.reason ?? '').trim().length < 10) die('A real run needs --reason with at least 10 characters.');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const db = await pool.connect();
try {
  const pairs = (await db.query(`SELECT DISTINCT ON (r.id) l.id AS keep, r.id AS drop, l.symbol, l.closed_at AS live_close, r.closed_at AS report_close
    FROM trades r JOIN mt_imported ir ON ir.user_id=r.user_id AND ir.trade_id=r.id AND ir.source='report'
    JOIN trades l ON l.user_id=r.user_id AND l.id<>r.id AND l.symbol=r.symbol AND l.side=r.side AND l.qty IS NOT DISTINCT FROM r.qty
      AND l.entry=r.entry AND l."exit"=r."exit" AND r.closed_at-l.closed_at BETWEEN interval '30 minutes' AND interval '4 hours'
    JOIN mt_imported il ON il.user_id=l.user_id AND il.trade_id=l.id AND il.source='live'
    WHERE r.user_id=$1 ORDER BY r.id, l.id`, [a.user])).rows;
  console.table(pairs);
  console.log(`${pairs.length} report copies would be merged into their live copy.`);
  if (!a.apply) { console.log('Dry run: nothing changed.'); process.exit(0); }
  await db.query('BEGIN');
  for (const p of pairs) {
    await db.query(`UPDATE trades l SET r_multiple=coalesce(l.r_multiple,r.r_multiple), stop=coalesce(l.stop,r.stop), target=coalesce(l.target,r.target),
      setup=coalesce(l.setup,r.setup) FROM trades r WHERE l.user_id=$1 AND l.id=$2 AND r.user_id=$1 AND r.id=$3`, [a.user, p.keep, p.drop]);
    await db.query('UPDATE journal_entries SET trade_id=$3 WHERE user_id=$1 AND trade_id=$2', [a.user, p.drop, p.keep]);
    await db.query('DELETE FROM mt_imported WHERE user_id=$1 AND trade_id=$2', [a.user, p.drop]);
    await db.query('DELETE FROM trades WHERE user_id=$1 AND id=$2', [a.user, p.drop]);
  }
  await db.query(`INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES('script:merge-duplicate-imports','merge_duplicate_imports',$1,$2)`,
    [a.user, JSON.stringify({ reason: a.reason.trim(), merged: pairs.length })]);
  await db.query('COMMIT'); console.log(`Merged ${pairs.length}.`);
} catch (e) { await db.query('ROLLBACK').catch(() => {}); die('Failed, nothing changed: ' + e.message); }
finally { db.release(); await pool.end(); }
