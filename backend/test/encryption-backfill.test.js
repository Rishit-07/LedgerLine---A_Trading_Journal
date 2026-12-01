import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { decryptField, isEncrypted } from '../src/field-crypto.js';

test('database migration encrypts legacy fields and preserves ciphertext on reruns', {
  skip: process.env.RUN_LOCAL_ENCRYPTION_DB_TEST !== '1',
}, async () => {
  // Dedicated loopback test service. Never inherit an application database address.
  const connectionString = 'postgresql://postgres:local-ci-only@127.0.0.1:55432/ledgerline_encryption_test';
  const env = { NODE_ENV: 'test', DATABASE_URL_UNPOOLED: connectionString, FIELD_ENCRYPTION_KEY: randomBytes(32).toString('base64') };
  const run = file => promisify(execFile)(process.execPath, [fileURLToPath(new URL('../src/' + file, import.meta.url))], { env });
  await run('migrate.js');
  const db = new pg.Client({ connectionString });
  await db.connect();
  try {
    const uid = randomUUID();
    await db.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [uid]);
    const {rows: [space]} = await db.query("INSERT INTO spaces(owner_id,name,description) VALUES($1,'Test','Test') RETURNING id", [uid]);
    await db.query("INSERT INTO mentor_notes(space_id,student_id,body) VALUES($1,$2,'mentor note')", [space.id, uid]);
    await db.query("INSERT INTO admin_user_notes(user_id,author_id,body) SELECT $1,$1,'admin note' FROM generate_series(1,5)", [uid]);
    await db.query("INSERT INTO billing_profiles(user_id,billing_name,billing_email,address,gstin) VALUES($1,'Test','n@example.test','street','tax id')", [uid]);
    const {rows: [order]} = await db.query("INSERT INTO report_checkouts(user_id,term,plan_ref) VALUES($1,'monthly','pro') RETURNING id", [uid]);
    await db.query("INSERT INTO billing_invoices(checkout_id,transaction_id,amount_paise,details) VALUES($1,$2,1,$3)", [order.id, uid, {address:'street',gstin:'tax id',plan:'pro'}]);
    const {rows: [mentor]} = await db.query("INSERT INTO mentor_verifications(user_id,status,live_photo) VALUES($1,'draft','photo') RETURNING id", [uid]);
    await db.query("INSERT INTO mentor_documents(verification_id,kind,image) VALUES($1,'certificate','document')", [mentor.id]);
    const snapshot = async () => (await db.query(`
      SELECT 'admin note' expected,body stored FROM admin_user_notes WHERE user_id=$1
      UNION ALL SELECT 'mentor note',body FROM mentor_notes WHERE student_id=$1
      UNION ALL SELECT 'street',address FROM billing_profiles WHERE user_id=$1
      UNION ALL SELECT 'tax id',gstin FROM billing_profiles WHERE user_id=$1
      UNION ALL SELECT 'street',details->>'address' FROM billing_invoices WHERE checkout_id=$2
      UNION ALL SELECT 'tax id',details->>'gstin' FROM billing_invoices WHERE checkout_id=$2
      UNION ALL SELECT 'photo',live_photo FROM mentor_verifications WHERE user_id=$1
      UNION ALL SELECT 'document',image FROM mentor_documents WHERE verification_id=$3
      ORDER BY 1,2`, [uid, order.id, mentor.id])).rows;
    await run('encrypt-existing.js');
    const encrypted = await snapshot();
    assert.equal(encrypted.length, 12);
    for (const {expected, stored} of encrypted) {
      assert.ok(isEncrypted(stored));
      assert.equal(decryptField(stored, env), expected);
    }
    await run('encrypt-existing.js');
    assert.deepEqual(await snapshot(), encrypted);
  } finally {
    await db.end();
  }
});
