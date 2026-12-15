import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { appPages, publicPages } from '../src/routes.js';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const shell = source('../index.html');
const footer = shell.match(/<footer class="lp-ft"[\s\S]*?<\/footer>/)?.[0] ?? '';
const landing = source('../src/pages/editorial-chapters.js');
const about = source('../src/pages/about.html');
const legal = source('../src/pages/legal.html');
const support = source('../src/pages/support.html');

test('landing footer uses registered pages and specific sections in both layouts', () => {
  const destinations = [...footer.matchAll(/\bhref="([^"]*)"/g)].map(([, href]) => href);
  assert.ok(destinations.length > 12);
  assert.equal(new Set(destinations).size, destinations.length);
  const registered = new Set([...Object.keys(appPages), ...publicPages]);
  for (const href of destinations) {
    if (href.startsWith('#')) {
      const id = href.slice(1);
      assert.ok(id && shell.includes(`id="${id}"`) && landing.includes(`id="${id}"`), href);
      continue;
    }
    const { pathname: path, hash, search } = new URL(href, 'https://ledgerline.test');
    assert.ok(registered.has(path), href);
    if (hash || search) {
      const target = path === '/about' && !search ? about
        : path === '/support' && search === '?topic=feedback' ? support : '';
      assert.ok(hash && target.includes(`id="${hash.slice(1)}"`), href);
    }
  }
  for (const path of ['/privacy', '/terms', '/cookies']) assert.ok(destinations.includes(path));
});

test('cookie settings is a keyboard-operable action on landing and policy pages', () => {
  assert.match(footer, /<button type="button" data-cookie-settings\b[^>]*>Cookie settings<\/button>/);
  assert.match(legal, /<button[^>]+type="button" data-cookie-settings data-legal-cookie-settings hidden>/);
  assert.doesNotMatch(footer, /<a\b[^>]*\bdata-cookie-settings/);
});
