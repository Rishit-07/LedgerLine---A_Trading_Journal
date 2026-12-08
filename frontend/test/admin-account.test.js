import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { adminPages } from '../src/routes.js';
import { adminShortcut, setAdminShortcut } from '../src/features/admin/account-preferences.js';

const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('admin profile and settings are recognized as admin routes and do not replace member links', () => {
  const accountMenu = source('pages/account-menu.js');
  const console = source('features/admin/console.js');
  for (const path of ['/admin/profile', '/admin/settings']) {
    assert.ok(Object.hasOwn(adminPages, path));
    assert.ok(accountMenu.includes(path));
    assert.ok(console.includes(path));
  }
  assert.match(accountMenu, /section === 'admin' \? adminItems : items/);
  assert.match(accountMenu, /\['\/profile','Profile','profile'\]/);
  assert.match(console, /section:'admin'/);
  assert.match(source('auth.js'), /Object\.hasOwn\(adminPages,destination\)/);
});

test('the pinned queue is allowlisted, browser-local and isolated per signed-in admin', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key,value) => values.set(key,value) };
  assert.deepEqual(adminShortcut('a',storage), ['/admin', 'Console home']);
  assert.ok(setAdminShortcut('a','/admin/chat',storage));
  assert.deepEqual(adminShortcut('a',storage), ['/admin/chat','Message reports']);
  assert.deepEqual(adminShortcut('b',storage), ['/admin','Console home']);
  assert.equal(setAdminShortcut('a','https://example.test',storage), false);
  assert.equal(setAdminShortcut('a','/admin/tickets',{setItem(){ throw Error('blocked'); }}), false);
  assert.equal(adminShortcut('a',storage)[0], '/admin/chat');
});
