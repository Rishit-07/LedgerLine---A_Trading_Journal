import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { dashboardMt5Label, refreshDashboardMt5Shortcut } from '../src/pages/dashboard-mt5-shortcut.js';
import { workspaceMorphPath } from '../src/pages/workspace-soft-path.js';

test('dashboard actions link directly to the existing MT5 sync and import settings tab', async () => {
  const dashboard = await readFile(new URL('../src/pages/dashboard.html', import.meta.url), 'utf8');
  const shortcut = dashboard.match(/<a class="btn btn-secondary" href="([^"]+)" data-button-icon="download"><span data-dash-mt5-label>MT5 sync &amp; import<\/span><\/a>/);
  assert.ok(shortcut, 'MT5 shortcut is visible in the dashboard actions');

  const origin = 'https://ledgerline.test';
  const destination = new URL(shortcut[1], origin);
  assert.equal(workspaceMorphPath(destination, origin), '/settings', 'click supports existing in-app navigation');
  assert.equal(destination.hash, '#metatrader', 'opens the MetaTrader tab, not the default Account tab');

  const settings = await readFile(new URL('../src/pages/account-settings.js', import.meta.url), 'utf8');
  assert.match(settings, /panel\('metatrader','MetaTrader',metatraderMarkup\)/);
});

test('shortcut distinguishes existing MT5 pairing from setup and keeps imports discoverable', () => {
  const pairedAt = '2026-05-01T00:00:00Z';
  assert.equal(dashboardMt5Label({ live:true, links:[{ platform:'mt5', pairedAt }] }), 'Manage MT5 sync & import');
  assert.equal(dashboardMt5Label({ live:true, links:[{ platform:'mt5', lastSeenAt:pairedAt }] }), 'Manage MT5 sync & import');
  assert.equal(dashboardMt5Label({ live:true, links:[{ platform:'mt4', pairedAt }, { platform:'mt5', pairedAt:null }] }), 'Connect MT5 or import');
  assert.equal(dashboardMt5Label({ live:true, links:[] }), 'Connect MT5 or import');
  assert.equal(dashboardMt5Label({ live:false, links:[{ platform:'mt5', pairedAt }] }), 'Import MT5 reports');
  assert.equal(dashboardMt5Label({ error:'unavailable' }), 'MT5 sync & import');
});

test('status failure keeps the fallback, and late responses do not update an abandoned dashboard', async () => {
  const label = { textContent:'MT5 sync & import' };
  const page = { isConnected:true, querySelector:()=>label };
  const failed = async (route, method) => {
    assert.equal(route, '/api/metatrader');
    assert.equal(method, 'GET');
    throw new Error('Offline');
  };
  await refreshDashboardMt5Shortcut(page, failed);
  assert.equal(label.textContent, 'MT5 sync & import');

  const controller = new AbortController();
  let finish;
  const request = () => new Promise(resolve => { finish = resolve; });
  const pending = refreshDashboardMt5Shortcut(page, request, controller.signal);
  controller.abort();
  finish({ live:true, links:[] });
  await pending;
  assert.equal(label.textContent, 'MT5 sync & import');

  await refreshDashboardMt5Shortcut(page, async () => ({ live:true, links:[] }));
  assert.equal(label.textContent, 'Connect MT5 or import');
});
