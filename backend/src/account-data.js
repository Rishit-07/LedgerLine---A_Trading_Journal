/* Data rights: export everything held about the signed-in account, and delete it.
   Both discover tables from the database catalogue, so a table added later is covered without editing this file. */
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Zip, ZipPassThrough } from 'fflate';
import { readJson, send } from './http.js';
import { decryptField } from './field-crypto.js';

const OWNER_COLUMNS = ['user_id', 'firebase_uid', 'owner_id', 'author_id'];
const MAX_ROWS_PER_TABLE = 50_000;
const SECRET_TABLES = new Set(['user_totp', 'totp_recovery_codes', 'admin_user_notes']);

/** Tables and columns that hold this account's id. Schema and table names come from the catalogue, never from the request. */
async function ownedColumns(db) {
  const { rows } = await db.query(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name = ANY($1::text[])
       AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE')
     ORDER BY table_name, column_name`, [OWNER_COLUMNS]);
  return rows;
}

export async function exportAccount(db, uid) {
  const out = { exportedAt: new Date().toISOString(), format: 'ledgerline-export-1', tables: {}, note: 'Images such as your profile picture and trade screenshots are binary and are left out of this file.' };
  for (const { table_name: table, column_name: column } of await ownedColumns(db)) {
    if (SECRET_TABLES.has(table)) continue;
    const { rows } = await db.query(
      `SELECT to_jsonb(t) - ARRAY(SELECT c.column_name FROM information_schema.columns c
          WHERE c.table_schema='public' AND c.table_name=$3 AND c.data_type='bytea') AS row
       FROM public.${quote(table)} t WHERE t.${quote(column)} = $1 LIMIT $2`, [uid, MAX_ROWS_PER_TABLE, table]);
    if (rows.length) out.tables[table] = [...(out.tables[table] ?? []), ...rows.map(({row}) => exportRow(table, row))];
  }
  return out;
}

const SCREENSHOT_BATCH = 8;
const BACKUP_MAX_BYTES = 2 * 1024 ** 3; // ZIP32; leave headroom for headers and directory.
const screenshotPath = (id, stage) => `screenshots/trade-${id}-${stage}.jpg`;

async function* zipChunks(db, uid, records) {
  const chunks = [];
  const zip = new Zip((error, bytes) => {
    if (error) throw error;
    if (bytes.length) chunks.push(bytes);
  });
  function add(path, bytes) {
    const file = new ZipPassThrough(path);
    zip.add(file);
    file.push(bytes, true);
    return chunks.splice(0);
  }
  yield* add('ledgerline-export.json', records);

  let cursor = ['0', ''];
  for (;;) {
    const { rows } = await db.query(
      `SELECT trade_id::text, stage, image FROM public.trade_screenshots
        WHERE user_id=$1 AND (trade_id, stage) > ($2::bigint, $3::text)
        ORDER BY trade_screenshots.trade_id, stage LIMIT $4`,
      [uid, ...cursor, SCREENSHOT_BATCH]);
    if (!rows.length) break;
    for (const { trade_id, stage, image } of rows) {
      yield* add(screenshotPath(trade_id, stage), image);
      cursor = [trade_id, stage];
    }
  }
  zip.end();
  yield* chunks;
}

async function sendBackup(pool, uid, response) {
  const db = await pool.connect();
  try {
    // Keep the account records and any screenshots from the same point in time.
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await db.query("SET LOCAL statement_timeout = '30s'");
    const { rows: [stats] } = await db.query(
      'SELECT count(*)::int AS count, coalesce(sum(octet_length(image)),0) AS bytes FROM public.trade_screenshots WHERE user_id=$1',
      [uid]);
    if (stats.count > 60_000 || Number(stats.bytes) > BACKUP_MAX_BYTES) {
      return send(response, 413, { error: 'Your screenshots exceed the single-backup size limit. Nothing was cleared.' });
    }
    const data = await exportAccount(db, uid);
    data.note = 'Trade screenshots are included as JPEG files. Profile pictures and other binary attachments are not included. This archive is for your records; it cannot be re-imported as a whole.';
    data.screenshots = { directory: 'screenshots/', filename: 'trade-<trade_id>-<before|after>.jpg', count: stats.count };
    const records = Buffer.from(JSON.stringify(data));
    if (records.length + Number(stats.bytes) > BACKUP_MAX_BYTES) {
      return send(response, 413, { error: 'Your data exceeds the single-backup size limit. Nothing was cleared.' });
    }
    response.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="ledgerline-backup.zip"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    await pipeline(Readable.from(zipChunks(db, uid, records)), response);
  } finally {
    await db.query('ROLLBACK').catch(() => {});
    db.release();
  }
}

function exportRow(table, row) {
  const { token_hash, ...result } = row;
  if (table === 'mentor_verifications') delete result.live_photo;
  if (table === 'device_sessions') delete result.id;
  if (table === 'notifications') delete result.dedupe_key;
  if (table === 'push_tokens') {
    delete result.token;
    delete result.device_id;
  }
  if (table === 'billing_profiles') {
    result.address = decryptField(result.address);
    result.gstin = decryptField(result.gstin);
  }
  return result;
}

const quote = (name) => '"' + String(name).replace(/"/g, '""') + '"';

/** Remove the account and everything that belongs to it in one transaction. Returns how many rows went. */
export async function deleteAccount(pool, uid) {
  const client = await pool.connect();
  let removed = 0;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '60s'");
    const columns = await ownedColumns(client);
    // Child tables first. Repeat while rows remain, because some tables depend on others (replies on posts).
    const targets = columns.filter((c) => c.table_name !== 'ledgerline_accounts');
    for (let pass = 0; pass < 4 && targets.length; pass += 1) {
      let progress = 0;
      for (const { table_name: table, column_name: column } of targets) {
        await client.query('SAVEPOINT row_group');
        try {
          const result = await client.query(`DELETE FROM public.${quote(table)} WHERE ${quote(column)} = $1`, [uid]);
          progress += result.rowCount;
          removed += result.rowCount;
          await client.query('RELEASE SAVEPOINT row_group');
        } catch (error) {
          if (error.code !== '23503') throw error; // blocked by a row in another table: try again next pass
          await client.query('ROLLBACK TO SAVEPOINT row_group');
        }
      }
      if (!progress) break;
    }
    const account = await client.query('DELETE FROM ledgerline_accounts WHERE firebase_uid = $1', [uid]);
    removed += account.rowCount;
    await client.query('INSERT INTO account_deletions (account_hash, rows_removed) VALUES ($1, $2)',
      [createHash('sha256').update(uid).digest('hex'), removed]);
    await client.query('COMMIT');
    return removed;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Start fresh: remove this account's trades (their journal notes and rule checks go with them) and the MetaTrader import records,
    and switch off live-sync connections so nothing old flows back in. The account, profile and settings stay. */
export async function clearTradeHistory(pool, uid) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL statement_timeout = '60s'");
    const has = async (name) => (await client.query('SELECT to_regclass($1) AS t', [name])).rows[0].t !== null;
    const count = async (sql) => (await client.query(sql, [uid])).rowCount;
    if (await has('mt_imported')) await client.query('DELETE FROM mt_imported WHERE user_id=$1', [uid]);
    const removed = await count('DELETE FROM trades WHERE user_id=$1');
    if (await has('import_batches')) await client.query('DELETE FROM import_batches WHERE user_id=$1', [uid]);
    if (await has('broker_accounts')) await client.query('DELETE FROM broker_accounts WHERE user_id=$1', [uid]);
    // The saved report total belongs to the old history too; a new import writes its own.
    if ((await client.query(`SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('user_profile') AND attname='mt_statement_net' AND NOT attisdropped`)).rowCount)
      await client.query('UPDATE user_profile SET mt_statement_net=NULL WHERE user_id=$1', [uid]);
    if (await has('mt_links')) await client.query('UPDATE mt_links SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [uid]);
    await client.query('COMMIT');
    return removed;
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
  finally { client.release(); }
}

const recentlyAuthenticated = (claims) => {
  const age = Date.now() / 1000 - claims.auth_time;
  return Number.isFinite(claims.auth_time) && age >= -60 && age <= 10 * 60;
};

export function createAccountDataApi(pool, authenticate, firebaseAuth) {
  return {
    async export(request, response) {
      const claims = await authenticate(request, response);
      if (!claims) return;
      try {
        if (new URL(request.url ?? '/', 'http://localhost').searchParams.get('format') === 'zip') {
          await sendBackup(pool, claims.uid, response);
          return;
        }
        const data = await exportAccount(pool, claims.uid);
        response.setHeader?.('Content-Disposition', 'attachment; filename="ledgerline-export.json"');
        send(response, 200, data);
      } catch {
        if (response.headersSent || response.destroyed) return;
        console.error('Could not export an account.');
        send(response, 503, { error: 'Your data export is unavailable. Try again in a moment.' });
      }
    },
    async clearTrades(request, response) {
      const claims = await authenticate(request, response);
      if (!claims) return;
      const { data, error } = await readJson(request, 1024);
      if (error) return send(response, error, { error: 'Send the confirmation as JSON.' });
      if (data?.confirm !== 'DELETE MY TRADES') return send(response, 400, { error: 'Type DELETE MY TRADES to confirm.' });
      if (!recentlyAuthenticated(claims)) {
        return send(response, 401, { error: 'Sign in again, then clear your trade history.', reauthenticate: true });
      }
      try { send(response, 200, { cleared: true, removed: await clearTradeHistory(pool, claims.uid) }); }
      catch { console.error('Could not clear a trade history.'); send(response, 503, { error: 'We could not clear your trade history. Nothing was removed. Try again in a moment.' }); }
    },
    async remove(request, response) {
      const claims = await authenticate(request, response);
      if (!claims) return;
      const { data, error } = await readJson(request, 1024);
      if (error) return send(response, error, { error: 'Send the confirmation as JSON.' });
      if (data?.confirm !== 'DELETE') return send(response, 400, { error: 'Type DELETE to confirm.' });
      // A token minted long ago is not proof the person is here now.
      if (!recentlyAuthenticated(claims)) {
        return send(response, 401, { error: 'Sign in again, then delete your account.', reauthenticate: true });
      }
      try {
        await deleteAccount(pool, claims.uid);
      } catch {
        console.error('Could not delete an account.');
        return send(response, 503, { error: 'We could not delete your account. Nothing was removed. Try again in a moment.' });
      }
      try { await firebaseAuth.deleteUser(claims.uid); } catch (cause) {
        if (cause?.code !== 'auth/user-not-found') console.error('Database rows were deleted but the sign-in record was not (' + (cause?.code ?? 'unknown') + ').');
      }
      send(response, 200, { deleted: true });
    },
  };
}
