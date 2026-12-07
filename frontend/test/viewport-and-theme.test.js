import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { bindBrowserThemeColor } from '../src/browser-theme.js';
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

test('first paint defaults to light but restores an explicitly saved dark preference', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal([...html.matchAll(/<meta name="theme-color"/g)].length, 1);
  const bootstrap = html.match(/try \{\s*var savedTheme[^]*?\}\s*catch \{\}/)?.[0];
  assert.ok(bootstrap);
  for (const saved of [null, 'dark', 'light']) {
    let dark;
    const meta = { content: '#f6f7fa', dataset: { darkColor: '#121722' } };
    runInNewContext(bootstrap, {
      localStorage: { getItem: () => saved },
      document: {
        documentElement: { classList: { toggle: (key, force) => { assert.equal(key, 'dark'); dark = force; } } },
        querySelector: () => meta,
      },
    });
    assert.equal(dark, saved === 'dark');
    assert.equal(meta.content, saved === 'dark' ? '#121722' : '#f6f7fa');
  }
});
