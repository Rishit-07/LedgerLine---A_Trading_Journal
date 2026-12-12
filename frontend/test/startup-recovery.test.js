import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const boot = html.match(/<script>\s*([\s\S]*?showStartupRecovery[\s\S]*?)<\/script>/)?.[1];

function load(page, { statusExists = true, online = true, reducedMotion = false, navigationType = 'navigate' } = {}) {
  const attributes = new Set(['data-page-loading']);
  const root = {
    dataset: {},
    classList: { toggle() {} },
    setAttribute: name => attributes.add(name),
    removeAttribute: name => attributes.delete(name),
    hasAttribute: name => attributes.has(name),
  };
  const status = { hidden: true }, wait = { hidden: true }, retry = { href: '' };
  const listens = new Map(), timers = [];
  const document = {
    documentElement: root,
    readyState: statusExists ? 'complete' : 'loading',
    querySelector: () => null,
    getElementById: id => !statusExists ? null : id === 'startup-status' ? status : id === 'startup-wait' ? wait : retry,
    addEventListener: (type, cb) => listens.set('document:' + type, cb),
  };
  runInNewContext(boot, {
    URL,
    URLSearchParams,
    matchMedia: () => ({
      matches: reducedMotion,
      addEventListener: (type, cb) => listens.set('media:' + type, cb),
    }),
    performance: { getEntriesByType: type => type === 'navigation' ? [{ type: navigationType }] : [] },
    Date: { now: () => 1234 },
    location: new URL(page),
    document,
    navigator: { onLine: online },
    window: {
      scrollY: 0,
      addEventListener: (type, cb) => listens.set('window:' + type, cb),
      removeEventListener: (type, cb) => {
        if (listens.get('window:' + type) === cb) listens.delete('window:' + type);
      },
    },
    localStorage: { getItem: () => null },
    setTimeout: (cb, duration) => timers.push({ cb, duration }),
  });
  return { root, status, wait, retry, listens, timers, ready: () => {
    statusExists = true;
    document.readyState = 'complete';
    listens.get('document:DOMContentLoaded')?.();
  } };
}

test('stalled auth offers a native navigation with a fresh document URL and preserved continuation', () => {
  assert.match(html, /<a[^>]*id="startup-retry"[^>]*href=""/);
  const p = load('https://ledgerline.test/auth?next=%2Fclubs&mode=signup&_ll_reload=9#invite=ABC');
  assert.equal(p.status.hidden, true);
  assert.equal(p.timers[0].duration, 4000);
  p.timers[0].cb();
  assert.equal(p.wait.hidden, false);
  assert.equal(p.status.hidden, true);
  assert.equal(p.timers[1].duration, 20000);
  p.timers[1].cb();
  assert.equal(p.status.hidden, false);
  assert.equal(p.root.hasAttribute('data-startup-failed'), true);
  const url = new URL(p.retry.href);
  assert.equal(url.pathname, '/auth');
  assert.equal(url.searchParams.get('next'), '/clubs');
  assert.equal(url.searchParams.get('mode'), 'signup');
  assert.deepEqual(url.searchParams.getAll('_ll_reload'), ['1234']);
  assert.equal(url.hash, '#invite=ABC');
  assert.equal(p.listens.has('document:click'), false);
});

test('an early module error waits for recovery markup rather than losing the first signal', () => {
  const p = load('https://ledgerline.test/auth', { statusExists: false });
  p.listens.get('window:error')({ target: { matches: () => true } });
  assert.equal(p.status.hidden, true);
  p.ready();
  assert.equal(p.status.hidden, false);
});

test('the watchdog never shows recovery when startup completed or the public home is visible', () => {
  const ready = load('https://ledgerline.test/auth');
  ready.root.removeAttribute('data-page-loading');
  ready.timers.forEach(timer => timer.cb());
  assert.equal(ready.wait.hidden, true);
  assert.equal(ready.status.hidden, true);
  const home = load('https://ledgerline.test/');
  home.timers.forEach(timer => timer.cb());
  assert.equal(home.root.hasAttribute('data-page-loading'), false);
  assert.equal(home.wait.hidden, true);
  assert.equal(home.status.hidden, true);
});

test('the homepage intro releases on interaction but not on the initial pageshow', () => {
  const home = load('https://ledgerline.test/');
  assert.equal(home.root.dataset.introStartup, '');
  home.listens.get('window:pageshow')({ type: 'pageshow', persisted: false });
  assert.equal(home.root.dataset.introStartup, '');
  home.listens.get('window:scroll')({ type: 'scroll' });
  assert.equal(home.root.dataset.introStartup, undefined);
  assert.equal(home.listens.has('window:scroll'), false);
});

test('the homepage intro does not gate reduced motion, opted-out or back/forward visits', () => {
  for (const home of [
    load('https://ledgerline.test/', { reducedMotion: true }),
    load('https://ledgerline.test/?intro=0'),
    load('https://ledgerline.test/', { navigationType: 'back_forward' }),
  ]) {
    assert.equal(home.root.dataset.introStartup, undefined);
    assert.equal(home.root.hasAttribute('data-page-loading'), false);
  }
});

test('the recovery panel includes hard-refresh shortcuts and a mobile fallback', () => {
  const panel = html.match(/id="startup-status"[\s\S]*?<\/div>/)?.[0];
  assert.match(panel, /<kbd>Ctrl\+Shift\+R<\/kbd>/);
  assert.match(panel, /<kbd>Cmd\+Shift\+R<\/kbd>/);
  assert.match(panel, /On a phone or tablet, close this tab/);
});

test('an offline connection offers recovery immediately rather than waiting for timeout', () => {
  const p = load('https://ledgerline.test/auth', { online: false });
  assert.equal(p.status.hidden, false);
  assert.equal(p.wait.hidden, true);
});

test('a missing main stylesheet has a self-styled fallback with native links', () => {
  const fallback = html.match(/<main id="startup-style-fallback">([\s\S]*?)<\/main>/)?.[1];
  assert.match(fallback, /<a href="">Try again<\/a>/);
  assert.match(fallback, /<a href="\/auth">Sign in<\/a>/);
  assert.match(html, /visibility:\s*var\(--ll-shell-visibility, hidden\)/);
  assert.match(html, /display:\s*var\(--ll-style-fallback, block\)/);
  const css = readFileSync(new URL('../src/styles/skeleton.css', import.meta.url), 'utf8');
  assert.match(css, /--ll-shell-visibility:\s*visible/);
  assert.match(css, /--ll-style-fallback:\s*none/);
});
