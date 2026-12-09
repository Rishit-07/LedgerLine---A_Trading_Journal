import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

function fixture({ revoke, token } = {}) {
  const values = new Map([['ledgerline-mfa-session', 'old-code'], ['ledgerline-device', 'device-one'], ['ledgerline-theme', 'dark']]);
  const storage = { getItem: key => values.get(key) ?? null, removeItem: key => values.delete(key), setItem: (key, value) => values.set(key, value) };
  const user = { getIdToken: token ?? (async () => 'id-token') };
  const auth = { currentUser: user, async signOut() { this.currentUser = null; } };
  const requests = [], deadlines = [];
  const sandbox = {
    location: { href: 'https://example.test/admin', origin: 'https://example.test' }, auth,
    sessionStorage: storage, localStorage: storage, URL, Headers, Response, Promise,
    AbortSignal: { timeout(ms) {
      const controller = new AbortController();
      deadlines.push({ ms, abort: () => controller.abort() });
      return controller.signal;
    } },
    window: { sessionStorage: storage, async fetch(path, init) {
      requests.push({ path, init });
      return revoke?.(path, init) ?? new Response('{}');
    } },
    // Regression should fail if a dialog is attempted; no DOM is needed otherwise.
    document: { createElement() { throw new Error('Sign-out must not prompt for two-step codes'); } },
  };
  const context = createContext(sandbox);
  const bindModule = (file, exports) => {
    const source = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
      .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
    return runInContext('(() => { ' + source + '\n return {' + exports.join(',') + '}; })()', context);
  };
  context.clearVisitTheme = bindModule('theme-preference.js', ['clearVisitTheme']).clearVisitTheme;
  const { installTwoStep, signOutCleanly } = bindModule('mfa.js', ['installTwoStep','signOutCleanly']);
  const { installDeviceSession } = bindModule('device-session.js', ['installDeviceSession']);
  installTwoStep();
  installDeviceSession();
  return { context, auth, storage, requests, deadlines, signOutCleanly };
}

test('admin account menu uses the shared clean sign-out path, not raw Firebase sign-out', () => {
  const consoleSource = readFileSync(new URL('../src/features/admin/console.js', import.meta.url), 'utf8');
  assert.match(consoleSource, /signOut:\s*\(\)\s*=>\s*signOutCleanly\(\(\)\s*=>\s*auth\.signOut\(\)\)/);
});

test('successful sign-out clears the theme for this tab, but failed sign-out does not', async () => {
  const app = fixture();
  await assert.rejects(app.signOutCleanly(async () => { throw new Error('Sign-out failed'); }), /Sign-out failed/);
  assert.equal(app.storage.getItem('ledgerline-theme'), 'dark');
  await app.signOutCleanly(() => app.auth.signOut());
  assert.equal(app.storage.getItem('ledgerline-theme'), null);
});

test('admin sign-out clears local session without an MFA prompt, even when revoke requires a fresh code', async () => {
  const app = fixture({ revoke: () => new Response('{"mfaRequired":true}', {status: 401}) });
  await app.signOutCleanly(() => app.auth.signOut());
  assert.equal(app.requests.length, 1);
  assert.equal(app.requests[0].path, '/api/sessions');
  assert.equal(new Headers(app.requests[0].init.headers).get('X-MFA-Session'), 'old-code');
  assert.equal(app.auth.currentUser, null);
  assert.equal(app.storage.getItem('ledgerline-mfa-session'), null);
  assert.equal(app.storage.getItem('ledgerline-device'), null);
});

test('the sign-out deadline includes a hung token lookup; it does not trigger a late revoke', async () => {
  let finishToken;
  const app = fixture({ token: () => new Promise(resolve => { finishToken = resolve; }) });
  const logout = app.signOutCleanly(() => app.auth.signOut());
  assert.equal(app.deadlines[0].ms, 3000);
  app.deadlines[0].abort();
  await logout;
  assert.equal(app.auth.currentUser, null);
  finishToken('late-token');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.requests.length, 0);
});

test('an MFA challenge in progress when sign-out starts does not open a modal', {timeout: 1000}, async () => {
  let decode, decoding, reads = 0;
  const decoded = new Promise(resolve => { decoding = resolve; });
  const app = fixture({ revoke: path => {
    if (path !== '/api/admin') return new Response('{}');
    return { ok: false, status: 401, clone: () => ({ json: () => {
      if (reads++) return Promise.resolve({ mfaRequired: true });
      decoding();
      return new Promise(resolve => { decode = resolve; });
    } }) };
  } });
  const original = app.context.window.fetch('/api/admin');
  await decoded;
  await app.signOutCleanly(() => app.auth.signOut());
  decode({ mfaRequired: true });
  assert.equal((await original).status, 401);
});

test('opening the actual account menu and clicking Sign out lands on auth after local session cleanup', async () => {
  const app = fixture({ revoke: () => new Response('{"mfaRequired":true}', {status: 401}) });
  const navigation = [];
  const makeElement = (props = {}) => {
    const attrs = new Map(), handlers = new Map();
    return {
      ...props,
      setAttribute: (key, value) => attrs.set(key, value),
      hasAttribute: key => attrs.has(key),
      toggleAttribute: (key, enabled) => enabled ? attrs.set(key, '') : attrs.delete(key),
      addEventListener: (key, fn) => handlers.set(key, fn),
      fire: (key, event) => handlers.get(key)?.(event),
      querySelectorAll: () => [],
    };
  };
  const panel = makeElement({ hidden:true, inert:true, style:{} });
  const trigger = makeElement({ getBoundingClientRect: () => ({ top: 10, bottom: 50 }) });
  const signOutButton = makeElement();
  const text = {};
  const account = makeElement({ querySelector: key => ({
    '[data-account-trigger]': trigger, nav: panel, '[data-sign-out]': signOutButton,
    '[data-account-name]': text, '[data-account-email]': {},
  }[key]) });
  const page = makeElement({ querySelector: () => ({ firstElementChild: account }) });
  const status = { textContent:'' };
  Object.assign(app.context, {
    page, status,
    signOutCleanly: app.signOutCleanly,
    profileInitials: () => 'TA', bindPageTheme: () => {},
    getComputedStyle: () => ({ zoom: 1 }),
  });
  Object.assign(app.context.location, { pathname:'/admin', replace: url => navigation.push(url) });
  Object.assign(app.context.window, { addEventListener() {}, innerHeight:700 });
  Object.assign(app.context.document, { addEventListener() {}, documentElement:{} });
  const source = readFileSync(new URL('../src/pages/account-menu.js', import.meta.url), 'utf8')
    .replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  runInContext(source + '\nbindAccountMenu(page, { signOut: () => signOutCleanly(() => auth.signOut()), destination: "/auth", status });', app.context);
  trigger.onclick({ detail:1 });
  assert.equal(panel.hidden, false);
  await signOutButton.fire('click');
  assert.equal(app.auth.currentUser, null);
  assert.deepEqual(navigation, ['/auth']);
  assert.equal(status.textContent, '');
});
