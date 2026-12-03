// Version covers the signup wording (including the age attestation), terms and privacy notice.
export const SIGNUP_VERSION = '2026-12-03';

export function acceptsSignup(data) {
  return data?.version === SIGNUP_VERSION && data.adult === true && data.acceptTerms === true;
}

export async function hasAccount(db, uid) {
  const { rowCount } = await db.query('SELECT 1 FROM ledgerline_accounts WHERE firebase_uid = $1', [uid]);
  return rowCount > 0;
}

// Insert the account and its server-timestamped acceptance together. A retry creates neither
// duplicate acceptance nor another welcome email. Legacy accounts are not backfilled.
export function createNewAccount(db, uid, welcome) {
  return db.query(`
    WITH account AS (
      INSERT INTO ledgerline_accounts (firebase_uid) VALUES ($1)
      ON CONFLICT (firebase_uid) DO NOTHING RETURNING firebase_uid, created_at
    ), acceptance AS (
      INSERT INTO terms_acceptances (user_id, document, version, method)
      SELECT a.firebase_uid, d.document, $3, 'signup_checkbox'
      FROM account a CROSS JOIN (VALUES ('terms'), ('privacy')) AS d(document)
    ), welcome AS (
      INSERT INTO ledgerline_welcome_emails (firebase_uid, payload)
      SELECT firebase_uid, $2::jsonb FROM account WHERE $2::jsonb IS NOT NULL
    )
    SELECT created_at FROM account
  `, [uid, welcome, SIGNUP_VERSION]);
}
