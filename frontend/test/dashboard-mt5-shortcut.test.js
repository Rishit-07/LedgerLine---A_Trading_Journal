import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { workspaceMorphPath } from '../src/pages/workspace-soft-path.js';

test('dashboard actions link directly to the existing MT5 sync and import settings tab', async () => {
  const dashboard = await readFile(new URL('../src/pages/dashboard.html', import.meta.url), 'utf8');
  const shortcut = dashboard.match(/<a class="btn btn-secondary" href="([^"]+)" data-button-icon="download">MT5 sync &amp; import<\/a>/);
  assert.ok(shortcut, 'MT5 shortcut is visible in the dashboard actions');

  const origin = 'https://ledgerline.test';
  const destination = new URL(shortcut[1], origin);
  assert.equal(workspaceMorphPath(destination, origin), '/settings', 'click supports existing in-app navigation');
  assert.equal(destination.hash, '#metatrader', 'opens the MetaTrader tab, not the default Account tab');

  const settings = await readFile(new URL('../src/pages/account-settings.js', import.meta.url), 'utf8');
  assert.match(settings, /panel\('metatrader','MetaTrader',metatraderMarkup\)/);
});
