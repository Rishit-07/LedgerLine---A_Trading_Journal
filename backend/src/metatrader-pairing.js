import {moderationAccount,moderationDenial} from './account-moderation.js';
import { createHash, createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { clientAddress } from './guard.js';

export const MAX_LINKS = 3;
const WINDOW_MS = 10 * 60_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;
const LIMITS = { issue_account: 5, issue_ip: 30, redeem_ip: 20, redeem_account: 10 };

export const hash = value => createHash('sha256').update(value).digest('hex');
export const newBridgeToken = () => 'llmt_' + randomBytes(32).toString('base64url');
const fail = (status, message, reason, retryAfter) => {
  throw Object.assign(new Error(message), { status, reason, retryAfter });
};
const invalid = () => fail(400, 'The pairing code is invalid, expired, or already used. Create a new code in Settings.', 'invalid_pairing_code');
const unavailable = () => fail(503, 'MT5 pairing is temporarily unavailable.', 'pairing_unavailable');

export function terminalName(value) {
  return typeof value === 'string' ? [...value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, 40).join('') : '';
}

export async function hasPairingSchema(db) {
  return (await db.query(
    "SELECT (to_regclass(format('%I.mt5_pairing_codes', current_schema())) IS NOT NULL AND to_regclass(format('%I.mt5_pairing_limits', current_schema())) IS NOT NULL) AS ready",
  )).rows[0]?.ready === true;
}

/** A single lock shared by legacy token creation, code issuance, and code redemption. */
export async function linkTransaction(pool, uid, action) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,52))', [uid]);
    const result = await action(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { db.release(); }
}

export async function requireLinkRoom(db, uid, pending = 0) {
  const { rows: [row] } = await db.query(
    'SELECT count(*)::int AS n FROM mt_links WHERE user_id=$1 AND revoked_at IS NULL', [uid],
  );
  if (Number(row.n) + Number(pending) >= MAX_LINKS) {
    fail(409, `You can have ${MAX_LINKS} connected terminals or pending codes. Disconnect one first or wait for the code to expire.`, 'connection_limit');
  }
}

export async function findPending(db, uid, time) {
  return (await db.query(
    'SELECT id FROM mt5_pairing_codes WHERE user_id=$1 AND expires_at>$2', [uid, time],
  )).rows[0];
}

export function createMetaTraderPairing(pool, { now, plans, address = clientAddress, secret = process.env.PROXY_KEY }) {
  // The managed ingress already requires a shared secret. Key low-entropy hashes
  // with it in production; direct installs without a proxy still store only hashes.
  const scopedHash = (scope, value) => {
    const message = 'ledgerline:mt5-' + scope + ':' + value;
    return secret ? createHmac('sha256', secret).update(message).digest('hex') : hash(message);
  };
  const codeHash = code => scopedHash('code', code);
  async function requirePlan(db, uid, time) {
    if (!await plans.hasPlan(db, uid, 'pro', time)) fail(403, 'Live sync needs an active Pro or Mentor plan.', 'needs_plan');
  }

  // UPSERT serializes increments for a subject across multiple instances. Keep the first-hit
  // window (also used to tell the terminal when it can retry); never extend it on rejected attempts.
  async function limit(scope, subject, time) {
    const { rows: [row] } = await pool.query(
      `INSERT INTO mt5_pairing_limits AS existing (scope,subject_hash,hits,resets_at) VALUES($1,$2,1,$3)
       ON CONFLICT(scope,subject_hash) DO UPDATE
         SET hits=CASE WHEN existing.resets_at<=$4 THEN 1 ELSE LEAST(existing.hits+1,$5+1) END,
             resets_at=CASE WHEN existing.resets_at<=$4 THEN excluded.resets_at ELSE existing.resets_at END
       RETURNING hits,resets_at`,
      [scope, scopedHash('limit:' + scope, subject), new Date(time.getTime() + WINDOW_MS), time, LIMITS[scope]],
    );
    if (row.hits > LIMITS[scope]) {
      fail(429, 'Too many pairing attempts. Wait and try again.', 'rate_limit',
        Math.max(1, Math.ceil((new Date(row.resets_at) - time) / 1000)));
    }
  }

  async function prune(time) {
    // Partial batches avoid locking a large number of expired records on a request.
    await pool.query(`DELETE FROM mt5_pairing_codes WHERE id IN
      (SELECT id FROM mt5_pairing_codes WHERE expires_at<=$1 ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)`, [time]);
    await pool.query(`DELETE FROM mt5_pairing_limits WHERE (scope,subject_hash) IN
      (SELECT scope,subject_hash FROM mt5_pairing_limits WHERE resets_at<=$1 ORDER BY resets_at LIMIT 100 FOR UPDATE SKIP LOCKED)`, [time]);
  }

  async function issue(uid, data, request) {
    const time = now();
    await requirePlan(pool, uid, time);
    if (!await hasPairingSchema(pool)) unavailable();
    await limit('issue_ip', address(request), time);
    await limit('issue_account', uid, time);
    await prune(time);
    return linkTransaction(pool, uid, async db => {
      const issuedAt = now();
      await requirePlan(db, uid, issuedAt);
      await requireLinkRoom(db, uid);
      const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      const expiresAt = new Date(issuedAt.getTime() + WINDOW_MS);
      const existing = await findPending(db, uid, issuedAt);
      const pairingId = existing?.id ?? randomUUID();
      await db.query(
        `INSERT INTO mt5_pairing_codes(id,user_id,label,code_hash,expires_at) VALUES($1,$2,$3,$4,$5)
         ON CONFLICT(user_id) DO UPDATE SET id=excluded.id,label=excluded.label,code_hash=excluded.code_hash,expires_at=excluded.expires_at`,
        [pairingId, uid, terminalName(data.name) || 'My MT5', codeHash(code), expiresAt],
      );
      return { code, expiresAt, pairingId };
    });
  }

  async function redeem(request, readBody) {
    const time = now();
    if (!await hasPairingSchema(pool)) unavailable();
    await limit('redeem_ip', address(request), time);
    const { error, data } = await readBody(request);
    if (error) fail(error, 'Send an MT5 pairing code as JSON.', 'invalid_pairing_code');
    const code = typeof data?.code === 'string' ? data.code.toUpperCase().replace(/[\s-]/g, '') : '';
    if (!CODE_PATTERN.test(code)) invalid();
    const digest = codeHash(code);
    const { rows: [owner] } = await pool.query(
      'SELECT user_id FROM mt5_pairing_codes WHERE code_hash=$1 AND expires_at>$2', [digest, time],
    );
    if (!owner) invalid();
    await limit('redeem_account', owner.user_id, time);
    return linkTransaction(pool, owner.user_id, async db => {
      const pairedAt = now();
      const { rows: [pending] } = await db.query(
        'SELECT id,label FROM mt5_pairing_codes WHERE user_id=$1 AND code_hash=$2 AND expires_at>$3',
        [owner.user_id, digest, pairedAt],
      );
      if (!pending || moderationDenial(await moderationAccount(db,owner.user_id),'POST','/api/metatrader/pair')) invalid();
      await requirePlan(db, owner.user_id, pairedAt);
      await requireLinkRoom(db, owner.user_id);
      const token = newBridgeToken();
      await db.query(
        `INSERT INTO mt_links(id,user_id,label,platform,token_hash,created_at,paired_at)
         VALUES($1,$2,$3,'mt5',$4,$5,$5)`,
        [pending.id, owner.user_id, pending.label, hash(token), pairedAt],
      );
      await db.query('DELETE FROM mt5_pairing_codes WHERE id=$1', [pending.id]);
      return { token };
    });
  }
  return { issue, redeem };
}
