/* Backfill encryption for private billing fields, verification proof and admin notes.
   Safe to run again; already encrypted values are skipped. Back up the database first. */
import pg from 'pg';
import { databaseConnectionString } from './database-connection.js';
import { decryptField, encryptField, isEncrypted } from './field-crypto.js';

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url || !process.env.FIELD_ENCRYPTION_KEY) { console.error('Set DATABASE_URL_UNPOOLED and FIELD_ENCRYPTION_KEY first.'); process.exit(2); }
const client = new pg.Client({ connectionString: databaseConnectionString(url), connectionTimeoutMillis: 10000 });
await client.connect();
try {
  // Only identifiers from this fixed schema list enter SQL. Lock one small batch at a time.
  for (const [table, keys, fields] of [
    ['billing_profiles', ['user_id'], ['gstin', 'address']],
    ['mentor_verifications', ['id'], ['live_photo']],
    ['mentor_documents', ['id'], ['image']],
    ['admin_user_notes', ['id'], ['body']],
    ['mentor_notes', ['space_id', 'student_id'], ['body']],
    ['billing_invoices', ['id'], ['details']],
  ]) {
    const columns = keys.join(', ');
    const keyParams = keys.map((_, i) => '$' + (i + 1)).join(', ');
    let cursor = [];
    do {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '5s'");
      const where = cursor.length ? `WHERE (${columns}) > (${keyParams})` : '';
      const {rows} = await client.query(`SELECT ${columns}, ${fields.join(', ')} FROM ${table} ${where} ORDER BY ${columns} LIMIT 4 FOR UPDATE`, cursor);
      for (const row of rows) {
        cursor = keys.map(key => row[key]);
        const record = table === 'billing_invoices' ? row.details : row;
        let changed = false;
        for (const field of table === 'billing_invoices' ? ['address', 'gstin'] : fields) {
          if (!record[field]) continue;
          if (isEncrypted(record[field])) { decryptField(record[field]); continue; }
          record[field] = encryptField(record[field]);
          changed = true;
        }
        if (changed) {
          const assignments = fields.map((field, i) => field + ' = $' + (keys.length + i + 1));
          await client.query(`UPDATE ${table} SET ${assignments.join(', ')} WHERE (${columns}) = (${keyParams})`, [...cursor, ...fields.map(field => row[field])]);
        }
      }
      await client.query('COMMIT');
      if (rows.length < 4) break;
    } while (true);
    console.log('Processed ' + table);
  }
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Encryption stopped. The current batch was rolled back. Check the key and schema before resuming.');
  process.exitCode = 1;
} finally {
  await client.end();
}
