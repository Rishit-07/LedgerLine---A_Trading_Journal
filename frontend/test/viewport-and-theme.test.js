import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { bindBrowserThemeColor } from '../src/browser-theme.js';
import { bindSavedTheme, currentTheme, clearVisitTheme, setVisitTheme } from '../src/theme-preference.js';
import { resolveNavLayout } from '../src/pages/workspace-nav-layout.js';

test('resizing preserves open navigation and the focused link while changing presentation', () => {
  const before = { docked: false, phone: true, wasOpen: true, inSidebar: true, onTrigger: false };
  assert.deepEqual(resolveNavLayout(before), { open: true, destination: null });
  assert.deepEqual(resolveNavLayout({ ...before, phone: false }), { open: true, destination: null });
  assert.deepEqual(resolveNavLayout({ ...before, docked: true }), { open: false, destination: null });
  assert.deepEqual(resolveNavLayout({ ...before, wasOpen: false }), { open: true, destination: null });
  assert.deepEqual(resolveNavLayout({ ...before, wasOpen: false, inSidebar: false }), { open: false, destination: null });
});

test('focus moves to the matching visible control when the old menu trigger goes away', () => {
  const before = { docked: false, phone: true, wasOpen: false, inSidebar: false, onTrigger: true };
  assert.equal(resolveNavLayout(before).destination, 'menu');
  assert.equal(resolveNavLayout({ ...before, phone: false }).destination, 'trigger');
  assert.equal(resolveNavLayout({ ...before, phone: false, docked: true }).destination, 'link');
});

test('theme chrome follows the rendered theme without observing unrelated DOM changes', () => {
  const oldObserver = globalThis.MutationObserver;
  let change;
  let observed;
  let disconnected = false;
  globalThis.MutationObserver = class {
    constructor(callback) { change = callback; }
    observe(root, options) { observed = { root, options }; }
    disconnect() { disconnected = true; }
  };
  try {
    let dark = false;
    const root = { classList: { contains: key => key === 'dark' && dark } };
    const meta = { dataset: { darkColor: '#121722', lightColor: '#f6f7fa' } };
    const dispose = bindBrowserThemeColor(root, meta);
    assert.equal(meta.content, '#f6f7fa');
    assert.deepEqual(observed, { root, options: { attributes: true, attributeFilter: ['class'] } });
    dark = true;
    change();
    assert.equal(meta.content, '#121722');
    dark = false;
    change();
    assert.equal(meta.content, '#f6f7fa');
    dispose();
    assert.ok(disconnected);
  } finally {
    if (oldObserver === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = oldObserver;
  }
});

test('first paint restores an explicit theme for this tab before an optional saved theme', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal([...html.matchAll(/<meta name="theme-color"/g)].length, 1);
  const bootstrap = html.match(/var savedTheme;[^]*?themeColor\.dataset\.darkColor;/)?.[0];
  assert.ok(bootstrap);
  for (const [session, saved, expectDark] of [
    [null, null, false], [null, 'dark', true], [null, 'light', false],
    ['dark', null, true], ['light', 'dark', false], ['dark', 'light', true],
    ['invalid', 'dark', true], ['blocked', 'dark', true],
  ]) {
    let dark;
    const env = {
      sessionStorage: { getItem() { if (session === 'blocked') throw Error('Storage blocked'); return session; } },
      localStorage: { getItem: () => saved },
    };
    const meta = { content: '#f6f7fa', dataset: { darkColor: '#121722' } };
    runInNewContext(bootstrap, {
      ...env,
      document: {
        documentElement: { classList: { toggle: (key, force) => { assert.equal(key, 'dark'); dark = force; } } },
        querySelector: () => meta,
      },
    });
    assert.equal(dark, expectDark);
    assert.equal(currentTheme(env), expectDark ? 'dark' : 'light');
    assert.equal(meta.content, expectDark ? '#121722' : '#f6f7fa');
  }
});

test('temporary selection and sign-out cleanup never write to optional storage', () => {
  const memory = new Map();
  const env = {
    sessionStorage: {
      getItem: key => memory.get(key),
      setItem: (key, value) => memory.set(key, value),
      removeItem: key => memory.delete(key),
    },
    localStorage: {
      getItem: () => 'light',
      setItem: () => assert.fail('A temporary theme must not write to local storage'),
      removeItem: () => assert.fail('Clearing a temporary theme must not remove the saved device preference'),
    },
  };
  assert.equal(currentTheme(env), 'light');
  assert.equal(memory.size, 0);
  setVisitTheme(true, env);
  assert.equal(currentTheme(env), 'dark');
  clearVisitTheme(env);
  assert.equal(currentTheme(env), 'light');
  assert.equal(memory.size, 0);
});

test('a saved theme from an open tab takes effect across LedgerLine pages', () => {
  const data = new Map();
  const localStorage = { getItem: key => data.get(key) };
  const sessionStorage = new Map();
  let receive, painted;
  const env = {
    localStorage,
    sessionStorage: { getItem: key => sessionStorage.get(key), setItem: (key, value) => sessionStorage.set(key, value) },
    addEventListener: (name, callback) => { assert.equal(name, 'storage'); receive = callback; },
    removeEventListener: (name, callback) => { assert.equal(name, 'storage'); assert.equal(callback, receive); receive = null; },
  };
  setVisitTheme(false, env);
  const stop = bindSavedTheme(dark => { painted = dark; }, env);
  data.set('ledgerline-theme', 'dark');
  receive({ key: 'ledgerline-theme', storageArea: {}, newValue: 'dark' });
  assert.equal(painted, undefined);
  receive({ key: 'ledgerline-theme', storageArea: localStorage, newValue: 'dark' });
  assert.equal(painted, true);
  assert.equal(currentTheme(env), 'dark');
  stop();
});
