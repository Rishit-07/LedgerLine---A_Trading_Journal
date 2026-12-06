#!/usr/bin/env node
/* Read-only. Shows why a user's calendar counts look wrong: per-day counts by account and source,
   and groups of trades that look like the same trade saved twice (same symbol, side, prices, size).
   Usage: DATABASE_URL=... node scripts/diagnose-imported-trades.js --user <firebase uid> [--tz Asia/Kolkata] */
import pg from 'pg';
import { parseArgs } from 'node:util';
const { values: a } = parseArgs({ options: { user: { type: 'string' }, tz: { type: 'string', default: 'Asia/Kolkata' } } });
if (!a.user || !process.env.DATABASE_URL) { console.error('Need --user and DATABASE_URL.'); process.exit(1); }
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
try {
  const base = `FROM trades t LEFT JOIN mt_imported i ON i.user_id=t.user_id AND i.trade_id=t.id WHERE t.user_id=$1`;
  console.log('Trades per day, split by account and source:');
  console.table((await pool.query(`SELECT (t.closed_at AT TIME ZONE $2)::date AS day, coalesce(split_part(i.ref,':',2),'manual') AS account,
      coalesce(i.source,'manual') AS source, count(*)::int AS trades ${base} AND t.closed_at IS NOT NULL GROUP BY 1,2,3 ORDER BY 1 DESC,2,3 LIMIT 80`, [a.user, a.tz])).rows);
  console.log('Probable doubles (same symbol, side, entry, exit, size, closing within 14 hours):');
  console.table((await pool.query(`SELECT t1.symbol, t1.side, t1.entry_price, t1.exit_price, t1.qty,
      t1.closed_at AS first_close, t2.closed_at AS second_close, i1.ref AS ref_a, i1.source AS src_a, i2.ref AS ref_b, i2.source AS src_b
    FROM trades t1 JOIN trades t2 ON t2.user_id=t1.user_id AND t2.id>t1.id AND t2.symbol=t1.symbol AND t2.side=t1.side
      AND t2.entry_price=t1.entry_price AND t2.exit_price=t1.exit_price AND t2.qty IS NOT DISTINCT FROM t1.qty
      AND abs(extract(epoch FROM t2.closed_at-t1.closed_at))<50400
    LEFT JOIN mt_imported i1 ON i1.user_id=t1.user_id AND i1.trade_id=t1.id LEFT JOIN mt_imported i2 ON i2.user_id=t2.user_id AND i2.trade_id=t2.id
    WHERE t1.user_id=$1 ORDER BY t1.closed_at DESC LIMIT 80`, [a.user])).rows);
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { await pool.end(); }
