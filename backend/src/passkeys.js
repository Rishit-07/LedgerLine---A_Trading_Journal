/* Passkeys: sign in with the fingerprint, face or screen lock of a device the person already owns.

   How it stays strong:
   - Only the public key is stored. A leaked database cannot be used to sign in, and there is no secret to phish.
   - The device must verify the person (fingerprint, face or PIN): userVerification is "required" and checked again here.
   - Every challenge is random, used once, and expires after five minutes. A copied response cannot be replayed.
   - The signature is only accepted for this site's own address (the origin and RP ID), so a look-alike site gets nothing.
   - A counter that goes backwards (a cloned key) is refused.
   - Adding or removing a passkey needs a sign-in from the last 10 minutes and the account's two-step code if it has one.
   - A passkey is already two factors (the device plus the person's fingerprint, face or PIN), so a passkey sign-in does not ask for the
     authenticator-app code again, for the same length of time an entered code would last. Password and Google sign-ins still do. The new-device checks and suspensions apply either way, and the
     reviewer account always keeps its authenticator-app step.
   - Everything fails closed: if passkeys are not configured, or the table is missing, they are simply switched off. */
import { randomBytes } from 'node:crypto';
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { readJson, send } from './http.js';
import { describeDevice } from './device-sessions.js';
import { isReviewerEmail } from './mentor-verification.js';
import { SESSION_HOURS } from './two-step.js';

export const CHALLENGE_MINUTES = 5;
export const MAX_PASSKEYS = 10;
export const MAX_OPEN_LOGIN_CHALLENGES = 20_000;
export const RECENT_SIGN_IN_SECONDS = 10 * 60;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const b64 = (bytes) => Buffer.from(bytes).toString('base64url');

/** The site address a passkey is tied to. Set from APP_URL, or PASSKEY_ORIGINS / PASSKEY_RP_ID to override.
    Returns null (passkeys off) unless every origin is HTTPS (or local) and the RP ID really belongs to them. */
export function passkeyConfig(env = process.env) {
  const raw = String(env.PASSKEY_ORIGINS || env.APP_URL || '').split(',').map((v) => v.trim()).filter(Boolean);
  if (!raw.length || raw.length > 5) return null;
  try {
    const origins = [...new Set(raw.map((value) => {
      const url = new URL(value);
      const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
      if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('insecure');
      return url.origin;
    }))];
    const rpID = String(env.PASSKEY_RP_ID || new URL(origins[0]).hostname).toLowerCase();
    if (!origins.every((origin) => { const host = new URL(origin).hostname; return host === rpID || host.endsWith('.' + rpID); })) return null;
    return { rpID, origins, rpName: 'Ledgerline' };
  } catch { return null; }
}

/** What the browser signed, read from its client data. Null unless it looks like one of ours. */
function clientDataOf(response) {
  try {
    const text = response?.response?.clientDataJSON;
    if (typeof text !== 'string' || text.length > 2048 || !BASE64URL.test(text)) return null;
    const data = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    return data && typeof data === 'object' ? data : null;
  } catch { return null; }
}

/** The challenge a browser signed. Null unless it looks like one of ours, or it was signed inside another site's frame
    (a hidden-frame trick): passkeys are only accepted when the person is on this site's own page. */
export function challengeOf(response) {
  const data = clientDataOf(response);
  if (!data || data.crossOrigin === true || data.topOrigin !== undefined) return null;
  const { challenge } = data;
  return typeof challenge === 'string' && challenge.length >= 16 && challenge.length <= 128 && BASE64URL.test(challenge) ? challenge : null;
}

/** Only the shape the library needs; everything else is dropped before it is verified. */
export function cleanResponse(value, kind) {
  const r = value?.response;
  const text = (v, max) => (typeof v === 'string' && v.length <= max && BASE64URL.test(v) ? v : null);
  if (!value || typeof value !== 'object' || value.type !== 'public-key' || !r || typeof r !== 'object') return null;
  const id = text(value.id, 1400), rawId = text(value.rawId, 1400), clientDataJSON = text(r.clientDataJSON, 2048);
  if (!id || !rawId || !clientDataJSON) return null;
  const clientExtensionResults = {};
  if (kind === 'register') {
    const attestationObject = text(r.attestationObject, 8192);
    if (!attestationObject) return null;
    const transports = Array.isArray(r.transports) ? r.transports.filter((t) => typeof t === 'string' && /^[a-z-]{1,20}$/.test(t)).slice(0, 8) : [];
    return { id, rawId, type: 'public-key', clientExtensionResults, response: { clientDataJSON, attestationObject, transports } };
  }
  const authenticatorData = text(r.authenticatorData, 2048), signature = text(r.signature, 2048);
  if (!authenticatorData || !signature) return null;
  const out = { id, rawId, type: 'public-key', clientExtensionResults, response: { clientDataJSON, authenticatorData, signature } };
  if (r.userHandle !== undefined && r.userHandle !== null) { const handle = text(r.userHandle, 256); if (!handle) return null; out.response.userHandle = handle; }
  return out;
}

class PasskeyError extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const clean = (value, fallback) => String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 60) || fallback;

/** `authenticate` is the app's request gate (it already checks two-step and the signed-in device).
    `firebaseAuth` needs getUser and createCustomToken. `notify(uid, kind, details)` raises a security alert. */
/** A session that began with a passkey carries this claim, set only by our own signed sign-in token. */
export const passkeySession = (claims, now = Date.now()) => claims?.passkey === true
  && Number.isFinite(claims.auth_time) && now / 1000 - claims.auth_time < SESSION_HOURS * 3600 && claims.auth_time <= now / 1000 + 60;

export function createPasskeyApi(pool, { authenticate, firebaseAuth, notify = async () => null, env = process.env, now = () => Date.now(), isReviewer = isReviewerEmail }) {
  const config = () => passkeyConfig(env);
  let tableCheck = { at: 0, ok: false };
  const tableReady = async () => {
    if (now() - tableCheck.at < 60_000) return tableCheck.ok;
    let ok = false;
    try { ok = (await pool.query("SELECT to_regclass('public.passkeys') IS NOT NULL AND to_regclass('public.passkey_challenges') IS NOT NULL AS ok")).rows[0]?.ok === true; } catch { ok = false; }
    tableCheck = { at: now(), ok };
    return ok;
  };
  const available = async () => Boolean(config()) && await tableReady();

  const fail = (response, error) => {
    if (error instanceof PasskeyError) return send(response, error.status, { error: error.message, ...error.extra });
    console.error('Passkey request failed (' + (error?.code ?? error?.name ?? 'error') + ').');
    return send(response, 503, { error: 'Passkeys are unavailable. Try again in a moment.' });
  };
  const ready = async () => {
    const cfg = config();
    if (!cfg || !(await tableReady())) throw new PasskeyError(503, 'Passkeys are not available on this server yet.', { available: false });
    return cfg;
  };
  const recent = (claims) => {
    if (!claims.auth_time || now() / 1000 - claims.auth_time > RECENT_SIGN_IN_SECONDS) {
      throw new PasskeyError(401, 'For your security, sign out and sign in again, then try once more.', { reauth: true });
    }
  };
  const body = async (request, max) => {
    const { data, error } = await readJson(request, max);
    if (error || !data || typeof data !== 'object' || Array.isArray(data)) throw new PasskeyError(error ?? 400, 'That request could not be read.');
    return data;
  };
  const saveChallenge = async (challenge, purpose, userId = null, handle = null) => {
    await pool.query('DELETE FROM passkey_challenges WHERE expires_at < $1', [new Date(now())]);
    if (userId) await pool.query("DELETE FROM passkey_challenges WHERE purpose = 'register' AND user_id = $1", [userId]);
    // Sign-in challenges can be requested by anyone, so the table has a ceiling that a flood cannot push past.
    if (purpose === 'login' && Number((await pool.query("SELECT count(*) FROM passkey_challenges WHERE purpose = 'login'")).rows[0].count) >= MAX_OPEN_LOGIN_CHALLENGES) {
      throw new PasskeyError(503, 'Too many sign-in attempts right now. Try again in a few minutes.');
    }
    await pool.query('INSERT INTO passkey_challenges (challenge, purpose, user_id, user_handle, expires_at) VALUES ($1, $2, $3, $4, $5)',
      [challenge, purpose, userId, handle, new Date(now() + CHALLENGE_MINUTES * 60_000)]);
  };
  /** Deletes the challenge as it is read, so it can only ever be used once. */
  const takeChallenge = async (challenge, purpose) => {
    const { rows } = await pool.query('DELETE FROM passkey_challenges WHERE challenge = $1 AND purpose = $2 AND expires_at > $3 RETURNING user_id, user_handle',
      [challenge, purpose, new Date(now())]);
    return rows[0] ?? null;
  };

  return {
    /** Public. Lets the sign-in page decide whether to show the passkey button. */
    async available(request, response) {
      try { send(response, 200, { available: await available() }); } catch (error) { fail(response, error); }
    },

    async list(request, response) {
      const claims = await authenticate(request, response); if (!claims) return;
      try {
        if (!(await available())) return send(response, 200, { available: false, items: [] });
        const { rows } = await pool.query('SELECT id::text, name, created_at, last_used_at, backed_up FROM passkeys WHERE user_id = $1 ORDER BY created_at', [claims.uid]);
        send(response, 200, { available: true, max: MAX_PASSKEYS, items: rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at, lastUsedAt: r.last_used_at, synced: r.backed_up })) });
      } catch (error) { fail(response, error); }
    },

    async registerOptions(request, response) {
      const claims = await authenticate(request, response); if (!claims) return;
      try {
        const cfg = await ready();
        recent(claims);
        const { rows } = await pool.query('SELECT credential_id, transports, user_handle FROM passkeys WHERE user_id = $1', [claims.uid]);
        if (rows.length >= MAX_PASSKEYS) throw new PasskeyError(409, 'You have reached the limit of ' + MAX_PASSKEYS + ' passkeys. Remove one first.');
        const handle = rows[0]?.user_handle ?? b64(randomBytes(32));
        const label = String(claims.email ?? claims.uid).slice(0, 100);
        const options = await generateRegistrationOptions({
          rpName: cfg.rpName, rpID: cfg.rpID, userName: label, userDisplayName: label,
          userID: Buffer.from(handle, 'base64url'), attestationType: 'none', timeout: 60_000,
          excludeCredentials: rows.map((r) => ({ id: r.credential_id, transports: r.transports })),
          // The key must live on the device and be unlocked by the person: fingerprint, face or PIN.
          authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
        });
        await saveChallenge(options.challenge, 'register', claims.uid, handle);
        send(response, 200, { options });
      } catch (error) { fail(response, error); }
    },

    async registerVerify(request, response) {
      const claims = await authenticate(request, response); if (!claims) return;
      try {
        const cfg = await ready();
        recent(claims);
        const data = await body(request, 16_384);
        const credential = cleanResponse(data.response, 'register');
        const challenge = credential && challengeOf(credential);
        if (!challenge) throw new PasskeyError(400, 'That passkey response could not be read.');
        const taken = await takeChallenge(challenge, 'register');
        if (!taken || taken.user_id !== claims.uid) throw new PasskeyError(400, 'That passkey request expired. Start again.');
        let result;
        try {
          result = await verifyRegistrationResponse({
            response: credential, expectedChallenge: challenge, expectedOrigin: cfg.origins, expectedRPID: cfg.rpID,
            requireUserPresence: true, requireUserVerification: true,
          });
        } catch { throw new PasskeyError(400, 'That passkey could not be verified.'); }
        if (!result.verified || !result.registrationInfo?.userVerified) throw new PasskeyError(400, 'That passkey could not be verified.');
        const { credential: key, credentialDeviceType, credentialBackedUp } = result.registrationInfo;
        const name = clean(data.name, describeDevice(String(request.headers['user-agent'] ?? '')) || 'Passkey');
        let saved;
        try {
          saved = await pool.query(
            `INSERT INTO passkeys (user_id, credential_id, user_handle, public_key, counter, transports, device_type, backed_up, name)
             SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9 WHERE (SELECT count(*) FROM passkeys WHERE user_id = $1) < $10
             RETURNING id::text, name, created_at`,
            [claims.uid, key.id, taken.user_handle, Buffer.from(key.publicKey), key.counter ?? 0, credential.response.transports ?? [], credentialDeviceType, credentialBackedUp, name, MAX_PASSKEYS]);
        } catch (error) {
          if (error?.code === '23505') throw new PasskeyError(409, 'This passkey is already registered.');
          throw error;
        }
        if (!saved.rowCount) throw new PasskeyError(409, 'You have reached the limit of ' + MAX_PASSKEYS + ' passkeys. Remove one first.');
        await notify(claims.uid, 'security', { title: 'A passkey was added to your account', body: '"' + name + '" can now sign in to your account. If this was not you, remove it under Settings, Security, and change your password.', target: '/settings#security', dedupe: 'passkey-add:' + saved.rows[0].id });
        send(response, 201, { passkey: { id: saved.rows[0].id, name: saved.rows[0].name, createdAt: saved.rows[0].created_at } });
      } catch (error) { fail(response, error); }
    },

    async remove(request, response) {
      const claims = await authenticate(request, response); if (!claims) return;
      try {
        await ready();
        recent(claims);
        const data = await body(request, 512);
        if (typeof data.id !== 'string' || !UUID.test(data.id)) throw new PasskeyError(400, 'Choose a passkey to remove.');
        const { rows } = await pool.query('DELETE FROM passkeys WHERE id = $1 AND user_id = $2 RETURNING name', [data.id, claims.uid]);
        if (!rows.length) throw new PasskeyError(404, 'That passkey was not found.');
        // Anything that was signed in with this passkey (a lost or stolen device) is signed out. This device must sign in again too.
        await firebaseAuth.revokeRefreshTokens?.(claims.uid).catch(() => null);
        await notify(claims.uid, 'security', { title: 'A passkey was removed from your account', body: '"' + rows[0].name + '" can no longer sign in. If this was not you, change your password now.', target: '/settings#security', dedupe: 'passkey-remove:' + data.id });
        send(response, 200, { removed: true, signedOut: true });
      } catch (error) { fail(response, error); }
    },

    /** Public. Starts a sign-in: the browser asks the person to unlock their device. */
    async loginOptions(request, response) {
      try {
        const cfg = await ready();
        const options = await generateAuthenticationOptions({ rpID: cfg.rpID, userVerification: 'required', timeout: 60_000, allowCredentials: [] });
        await saveChallenge(options.challenge, 'login');
        send(response, 200, { options });
      } catch (error) { fail(response, error); }
    },

    /** Public. Checks the signed answer and, only if every check passes, returns a one-time Firebase sign-in token. */
    async loginVerify(request, response) {
      const refuse = () => new PasskeyError(401, 'That passkey could not be used to sign in. Try again, or use your password.');
      try {
        const cfg = await ready();
        const data = await body(request, 16_384);
        const credential = cleanResponse(data.response, 'login');
        const challenge = credential && challengeOf(credential);
        if (!challenge) throw refuse();
        if (!(await takeChallenge(challenge, 'login'))) throw new PasskeyError(400, 'That sign-in request expired. Try again.');
        const { rows: [stored] } = await pool.query('SELECT user_id, credential_id, user_handle, public_key, counter, transports FROM passkeys WHERE credential_id = $1', [credential.id]);
        if (!stored) throw refuse();
        // Our passkeys always live on the device, so a real sign-in always names the person. One that names nobody, or somebody
        // else, is never accepted.
        if (credential.response.userHandle !== stored.user_handle) throw refuse();
        let result;
        try {
          result = await verifyAuthenticationResponse({
            response: credential, expectedChallenge: challenge, expectedOrigin: cfg.origins, expectedRPID: cfg.rpID,
            credential: { id: stored.credential_id, publicKey: new Uint8Array(stored.public_key), counter: Number(stored.counter), transports: stored.transports },
            requireUserVerification: true,
          });
        } catch { throw refuse(); }
        if (!result.verified || !result.authenticationInfo.userVerified) throw refuse();
        // Require an atomic counter advance for counters in use. Authenticators that do not implement a
        // counter can keep reporting zero; their one-time challenge still prevents reuse of a response.
        const advanced = await pool.query(
          'UPDATE passkeys SET counter = $2, last_used_at = $3, backed_up = $4 WHERE credential_id = $1 AND (counter < $2 OR (counter = 0 AND $2 = 0)) RETURNING user_id',
          [stored.credential_id, result.authenticationInfo.newCounter, new Date(now()), result.authenticationInfo.credentialBackedUp]);
        if (!advanced.rowCount) throw refuse();
        const uid = stored.user_id;
        if (!(await pool.query('SELECT 1 FROM ledgerline_accounts WHERE firebase_uid = $1', [uid])).rowCount) throw refuse();
        let user;
        try { user = await firebaseAuth.getUser(uid); } catch { throw refuse(); }
        if (user.disabled) throw refuse();
        if (user.emailVerified !== true) throw new PasskeyError(403, 'Verify your email address to continue.');
        // The reviewer account is the one exception: it keeps its authenticator-app step on every sign-in.
        send(response, 200, { token: await firebaseAuth.createCustomToken(uid, isReviewer(user.email) ? undefined : { passkey: true }) });
      } catch (error) { fail(response, error); }
    },
  };
}
