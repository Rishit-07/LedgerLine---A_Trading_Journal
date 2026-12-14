import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomUUID, sign as cryptoSign } from 'node:crypto';
import { Readable } from 'node:stream';
import pg from 'pg';
import { isoCBOR } from '@simplewebauthn/server/helpers';
import { challengeOf, cleanResponse, createPasskeyApi, MAX_PASSKEYS, passkeyConfig, passkeySession } from '../src/passkeys.js';

const ORIGIN = 'https://app.example';
const RP_ID = 'app.example';
const sha256 = (data) => createHash('sha256').update(data).digest();
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');

/** A tiny software authenticator: it makes real WebAuthn messages, so the real verification code is what gets tested. */
function authenticator({ origin = ORIGIN, rpId = RP_ID, uv = true, crossOrigin = false } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' });
  const cose = isoCBOR.encode(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')]]));
  const credentialId = Buffer.from(randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''), 'hex');
  let counter = 0;
  const flags = (extra = 0) => 0x01 | (uv ? 0x04 : 0) | extra;
  const header = (c, extra, rp) => Buffer.concat([sha256(rp), Buffer.from([flags(extra)]), Buffer.from([(c >>> 24) & 255, (c >>> 16) & 255, (c >>> 8) & 255, c & 255])]);
  return {
    id: b64u(credentialId),
    set origin(value) { origin = value; },
    set uv(value) { uv = value; },
    set crossOrigin(value) { crossOrigin = value; },
    set counter(value) { counter = value; },
    get counter() { return counter; },
    register(options) {
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin }));
      const credLen = Buffer.alloc(2); credLen.writeUInt16BE(credentialId.length);
      const authData = Buffer.concat([header(counter, 0x40, rpId), Buffer.alloc(16), credLen, credentialId, Buffer.from(cose)]);
      const attestationObject = isoCBOR.encode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]));
      return { id: b64u(credentialId), rawId: b64u(credentialId), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(clientDataJSON), attestationObject: b64u(attestationObject), transports: ['internal'] } };
    },
    assert(options, { handle, bump = 1, key = privateKey, type = 'webauthn.get' } = {}) {
      counter += bump;
      const clientDataJSON = Buffer.from(JSON.stringify({ type, challenge: options.challenge, origin, crossOrigin }));
      const authData = header(counter, 0, rpId);
      const signature = cryptoSign('sha256', Buffer.concat([authData, sha256(clientDataJSON)]), { key, dsaEncoding: 'der' });
      const out = { id: b64u(credentialId), rawId: b64u(credentialId), type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authData), signature: b64u(signature) } };
      if (handle) out.response.userHandle = handle;
      return out;
    },
  };
}

test('only a secure site address is accepted, and the RP ID must belong to it', () => {
  assert.deepEqual(passkeyConfig({ APP_URL: 'https://app.example/path' }), { rpID: 'app.example', origins: [ORIGIN], rpName: 'Ledgerline' });
  assert.equal(passkeyConfig({}), null);
  assert.equal(passkeyConfig({ APP_URL: 'http://app.example' }), null);
  assert.equal(passkeyConfig({ APP_URL: 'not a url' }), null);
  assert.equal(passkeyConfig({ APP_URL: 'https://app.example', PASSKEY_RP_ID: 'other.example' }), null);
  assert.deepEqual(passkeyConfig({ PASSKEY_ORIGINS: 'https://www.app.example,https://app.example', PASSKEY_RP_ID: 'app.example' }).origins, ['https://www.app.example', ORIGIN]);
  assert.equal(passkeyConfig({ APP_URL: 'http://localhost:5173' }).rpID, 'localhost');
});

test('responses are cut down to the expected shape and junk is dropped', () => {
  const a = authenticator();
  const good = a.assert({ challenge: b64u(Buffer.alloc(32, 7)) });
  assert.ok(cleanResponse(good, 'login'));
  assert.equal(challengeOf(good), b64u(Buffer.alloc(32, 7)));
  assert.equal(cleanResponse({ ...good, type: 'password' }, 'login'), null);
  assert.equal(cleanResponse({ ...good, id: 'not base64url!' }, 'login'), null);
  assert.equal(cleanResponse({ ...good, response: { ...good.response, signature: 5 } }, 'login'), null);
  assert.equal(cleanResponse(good, 'register'), null);   // no attestation object
  assert.equal(cleanResponse(null, 'login'), null);
  assert.equal(challengeOf({ response: { clientDataJSON: b64u('not json') } }), null);
  assert.equal(challengeOf({ response: { clientDataJSON: b64u(JSON.stringify({ challenge: 'short' })) } }), null);
  const extra = cleanResponse({ ...good, evil: 1, response: { ...good.response, extra: 'x' } }, 'login');
  assert.equal(extra.evil, undefined); assert.equal(extra.response.extra, undefined);
});

const url = process.env.STREAK_TEST_DATABASE_URL;
const pool = url ? new pg.Pool({ connectionString: url, max: 6 }) : null;
const hasTable = pool ? (await pool.query("SELECT to_regclass('public.passkeys') IS NOT NULL AS ok")).rows[0].ok : false;
const opts = { skip: !hasTable && 'needs STREAK_TEST_DATABASE_URL with migration 105 applied' };
const made = [];
const started = new Date();
let clock = Date.now();
const env = { APP_URL: ORIGIN };
const firebaseUsers = new Map();
const reviewers = new Set();
const minted = [];
const mintedClaims = [];
const firebaseAuth = {
  revoked: [],
  async revokeRefreshTokens(uid) { this.revoked.push(uid); },
  async getUser(uid) { const u = firebaseUsers.get(uid); if (!u) throw new Error('none'); return u; },
  async createCustomToken(uid, claims) { minted.push(uid); mintedClaims.push(claims); return 'custom-token-for-' + uid; },
};
const notices = [];
const api = createPasskeyApi(pool, {
  authenticate: async (request) => request.claims, firebaseAuth, env, now: () => clock, isReviewer: (email) => reviewers.has(email),
  notify: async (uid, kind, details) => { notices.push({ uid, kind, ...details }); },
});

function call(handler, body, claims) {
  const raw = body === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body));
  const req = Readable.from(raw.length ? [raw] : []); req.method = 'POST'; req.url = '/x'; req.claims = claims;
  req.headers = { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Safari' };
  return new Promise((ok, fail) => {
    const res = { writeHead(c) { this.status = c; }, end(t) { ok({ status: this.status, body: t ? JSON.parse(t) : null }); } };
    handler(req, res).catch(fail);
  });
}
const person = async ({ emailVerified = true, disabled = false } = {}) => {
  const uid = 'pk-test-' + randomUUID();
  await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)', [uid]);
  made.push(uid);
  firebaseUsers.set(uid, { uid, email: uid + '@example.com', emailVerified, disabled });
  return { uid, email: uid + '@example.com', auth_time: Math.floor(clock / 1000) };
};
/** Add a passkey the way a browser would. Returns the authenticator and its user handle. */
async function enrol(claims, device = authenticator()) {
  const { body: { options } } = await call(api.registerOptions, {}, claims);
  const done = await call(api.registerVerify, { response: device.register(options), name: 'My phone' }, claims);
  assert.equal(done.status, 201, JSON.stringify(done.body));
  return { device, handle: options.user.id, id: done.body.passkey.id };
}
async function signIn(device, { handle, ...assertOpts } = {}, mutate = (r) => r) {
  const { body: { options } } = await call(api.loginOptions, {});
  const response = mutate(device.assert(options, { handle, ...assertOpts }));
  return { options, result: await call(api.loginVerify, { response }) };
}

test.after(async () => {
  if (!pool) return;
  if (made.length) await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid = ANY($1)', [made]);
  await pool.query('DELETE FROM passkey_challenges WHERE created_at >= $1', [started]);
  await pool.end();
});

test('register a passkey, sign in with it, and the token is minted once', opts, async () => {
  const me = await person();
  assert.deepEqual((await call(api.available, undefined)).body, { available: true });
  const { device, handle, id } = await enrol(me);
  const list = await new Promise((ok) => { const res = { writeHead() {}, end: (t) => ok(JSON.parse(t)) }; api.list({ claims: me, headers: {} }, res); });
  assert.equal(list.items.length, 1); assert.equal(list.items[0].id, id); assert.equal(list.items[0].name, 'My phone');
  assert.equal(JSON.stringify(list).includes('public'), false);
  assert.ok(notices.some((n) => n.uid === me.uid && n.kind === 'security' && /added/.test(n.title)));
  const { result } = await signIn(device, { handle });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.token, 'custom-token-for-' + me.uid);
  const row = (await pool.query('SELECT counter, last_used_at FROM passkeys WHERE id = $1', [id])).rows[0];
  assert.equal(Number(row.counter), 1); assert.ok(row.last_used_at);
});

test('a captured sign-in cannot be replayed', opts, async () => {
  const me = await person();
  const { device, handle } = await enrol(me);
  const { body: { options } } = await call(api.loginOptions, {});
  const response = device.assert(options, { handle });
  assert.equal((await call(api.loginVerify, { response })).status, 200);
  const again = await call(api.loginVerify, { response });
  assert.equal(again.status, 400); assert.equal(again.body.token, undefined);
  // A fresh challenge with the old, now-stale counter is refused too (the key went backwards).
  device.counter = 0;
  const { result } = await signIn(device, { handle, bump: 0 });
  assert.equal(result.status, 401);
});

test('a challenge that was never issued, or has expired, is refused', opts, async () => {
  const me = await person();
  const { device, handle } = await enrol(me);
  const invented = device.assert({ challenge: b64u(Buffer.alloc(32, 9)) }, { handle });
  assert.equal((await call(api.loginVerify, { response: invented })).status, 400);
  const { body: { options } } = await call(api.loginOptions, {});
  clock += 6 * 60_000;
  const late = await call(api.loginVerify, { response: device.assert(options, { handle }) });
  assert.equal(late.status, 400); assert.equal(late.body.token, undefined);
  clock -= 6 * 60_000;
});

test('a look-alike site cannot collect a working sign-in', opts, async () => {
  const me = await person();
  const { device, handle } = await enrol(me);
  device.origin = 'https://app.example.evil.test';
  const { result } = await signIn(device, { handle });
  assert.equal(result.status, 401); assert.equal(result.body.token, undefined);
  device.origin = ORIGIN;
  const wrongRp = authenticator({ rpId: 'evil.test' });
  const { body: { options } } = await call(api.registerOptions, {}, me);
  assert.equal((await call(api.registerVerify, { response: wrongRp.register(options) }, me)).status, 400);
});

test('the device must verify the person, not just be present', opts, async () => {
  const me = await person();
  const lazy = authenticator({ uv: false });
  const { body: { options } } = await call(api.registerOptions, {}, me);
  assert.equal((await call(api.registerVerify, { response: lazy.register(options) }, me)).status, 400);
  const { device, handle } = await enrol(me);
  device.uv = false;   // the same key, but the device did not check who was holding it
  const { result } = await signIn(device, { handle });
  assert.equal(result.status, 401); assert.equal(result.body.token, undefined);
});

test('a forged signature or someone else\'s handle is refused', opts, async () => {
  const me = await person(), other = await person();
  const mine = await enrol(me), theirs = await enrol(other);
  const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  assert.equal((await signIn(mine.device, { handle: mine.handle, key: stranger })).result.status, 401);
  assert.equal((await signIn(mine.device, { handle: theirs.handle })).result.status, 401);
  assert.equal((await signIn(mine.device, { handle: mine.handle, type: 'webauthn.create' })).result.status, 401);
  assert.equal((await signIn(mine.device, { handle: mine.handle }, (r) => ({ ...r, id: theirs.device.id, rawId: theirs.device.id }))).result.status, 401);
  assert.equal(minted.includes(other.uid), false);
});

test('adding or removing a passkey needs a recent sign-in', opts, async () => {
  const me = await person();
  const old = { ...me, auth_time: Math.floor(clock / 1000) - 11 * 60 };
  const denied = await call(api.registerOptions, {}, old);
  assert.equal(denied.status, 401); assert.equal(denied.body.reauth, true);
  const { id } = await enrol(me);
  assert.equal((await call(api.remove, { id }, old)).status, 401);
  assert.equal((await pool.query('SELECT 1 FROM passkeys WHERE id = $1', [id])).rowCount, 1);
});

test('a registration challenge belongs to one person', opts, async () => {
  const me = await person(), other = await person();
  const { body: { options } } = await call(api.registerOptions, {}, me);
  const stolen = await call(api.registerVerify, { response: authenticator().register(options) }, other);
  assert.equal(stolen.status, 400);
  assert.equal((await pool.query('SELECT 1 FROM passkeys WHERE user_id = $1', [other.uid])).rowCount, 0);
});

test('the same device cannot be added twice, and there is a limit', opts, async () => {
  const me = await person();
  const first = await enrol(me);
  const { body: { options } } = await call(api.registerOptions, {}, me);
  assert.ok(options.excludeCredentials.some((c) => c.id === first.device.id));
  assert.equal((await call(api.registerVerify, { response: first.device.register(options) }, me)).status, 409);
  for (let i = 1; i < MAX_PASSKEYS; i += 1) await enrol(me);
  const full = await call(api.registerOptions, {}, me);
  assert.equal(full.status, 409);
});

test('removing a passkey stops it signing in and only works on your own', opts, async () => {
  const me = await person(), other = await person();
  const mine = await enrol(me);
  assert.equal((await call(api.remove, { id: mine.id }, other)).status, 404);
  assert.equal((await call(api.remove, { id: 'not-a-uuid' }, me)).status, 400);
  assert.equal((await call(api.remove, { id: mine.id }, me)).status, 200);
  assert.ok(notices.some((n) => n.uid === me.uid && /removed/.test(n.title)));
  assert.equal((await signIn(mine.device, { handle: mine.handle })).result.status, 401);
});

test('disabled or unverified accounts get no token', opts, async () => {
  const off = await person({ disabled: true }), unverified = await person({ emailVerified: false });
  const a = await enrol(off), b = await enrol(unverified);
  assert.equal((await signIn(a.device, { handle: a.handle })).result.status, 401);
  const blocked = (await signIn(b.device, { handle: b.handle })).result;
  assert.equal(blocked.status, 403); assert.equal(blocked.body.token, undefined);
});

test('without a configured site address passkeys are simply off', opts, async () => {
  const off = createPasskeyApi(pool, { authenticate: async (r) => r.claims, firebaseAuth, env: {}, now: () => clock });
  const out = await call(off.loginOptions, {});
  assert.equal(out.status, 503); assert.equal(out.body.available, false);
  const me = await person();
  assert.equal((await call(off.registerOptions, {}, me)).status, 503);
});

test('a passkey sign-in counts as both factors, except for the reviewer account', opts, async () => {
  const me = await person(), boss = await person();
  reviewers.add(boss.email);
  const a = await enrol(me), b = await enrol(boss);
  const before = mintedClaims.length;
  assert.equal((await signIn(a.device, { handle: a.handle })).result.status, 200);
  assert.equal((await signIn(b.device, { handle: b.handle })).result.status, 200);
  assert.deepEqual(mintedClaims.slice(before), [{ passkey: true }, undefined]);
  const stamp = Math.floor(Date.now() / 1000);
  assert.equal(passkeySession({ passkey: true, auth_time: stamp }), true);
  assert.equal(passkeySession({ passkey: 'true', auth_time: stamp }), false);
  assert.equal(passkeySession({ auth_time: stamp }), false);
  assert.equal(passkeySession(null), false);
});

test('a sign-in made inside another site\'s frame is refused', opts, async () => {
  const me = await person();
  const { device, handle } = await enrol(me);
  device.crossOrigin = true;
  const { result } = await signIn(device, { handle });
  assert.equal(result.status, 401); assert.equal(result.body.token, undefined);
  const framed = authenticator({ crossOrigin: true });
  const { body: { options } } = await call(api.registerOptions, {}, me);
  assert.equal((await call(api.registerVerify, { response: framed.register(options) }, me)).status, 400);
});

test('a sign-in that does not name the person is refused', opts, async () => {
  const me = await person();
  const { device } = await enrol(me);
  assert.equal((await signIn(device, {})).result.status, 401);   // no user handle at all
});

test('the skip of the authenticator code lasts only as long as a typed code would', () => {
  const now = Date.now(), fresh = Math.floor(now / 1000) - 60;
  assert.equal(passkeySession({ passkey: true, auth_time: fresh }, now), true);
  assert.equal(passkeySession({ passkey: true, auth_time: Math.floor(now / 1000) - 24 * 3600 * 400 }, now), false);
  assert.equal(passkeySession({ passkey: true, auth_time: Math.floor(now / 1000) + 3600 }, now), false);
  assert.equal(passkeySession({ passkey: true }, now), false);
  assert.equal(passkeySession({ auth_time: fresh }, now), false);
});

test('removing a passkey signs the account out everywhere', opts, async () => {
  const me = await person();
  const { id } = await enrol(me);
  const before = firebaseAuth.revoked.length;
  const done = await call(api.remove, { id }, me);
  assert.equal(done.status, 200); assert.equal(done.body.signedOut, true);
  assert.deepEqual(firebaseAuth.revoked.slice(before), [me.uid]);
});

test('the pile of open sign-in challenges has a ceiling', opts, async () => {
  const inserted = await pool.query("INSERT INTO passkey_challenges (challenge, purpose, expires_at) SELECT 'flood' || n || repeat('x', 20), 'login', now() + interval '3 minutes' FROM generate_series(1, 20000) n ON CONFLICT DO NOTHING");
  try {
    const out = await call(api.loginOptions, {});
    assert.equal(out.status, 503); assert.equal(out.body.options, undefined);
  } finally { await pool.query("DELETE FROM passkey_challenges WHERE challenge LIKE 'flood%'"); }
  assert.equal((await call(api.loginOptions, {})).status, 200);
});
