import test from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { appPages, adminPages, publicPages, prefixPages, legacyPages } from '../src/routes.js';
import { renderSkeletonLayout, routeLayouts, routeSkeleton, skeletonLayoutNames, startupSkeletonModel } from '../src/skeleton-layouts.js';

test('every known route selects an authored skeleton rather than the fallback', () => {
  const paths = [...Object.keys(appPages), ...Object.keys(adminPages), ...publicPages, ...prefixPages, ...legacyPages];
  const named = new Set(skeletonLayoutNames);
  for (const path of paths.filter(path => path !== '/')) {
    const route = routeSkeleton(path.replace('*', 'example'));
    assert.notEqual(route.layout, 'default', path);
    assert.ok(named.has(route.layout), path + ' -> ' + route.layout);
    assert.ok(renderSkeletonLayout(route.layout).includes('skel-'), path);
  }
  assert.equal(routeSkeleton('/').kind, 'landing');
  assert.equal(routeSkeleton('/not-a-known-route').kind, 'article');
  assert.equal(routeSkeleton('/__proto__').layout, 'default');
  assert.equal(routeSkeleton('/streak').kind, 'app');
  assert.equal(routeSkeleton('/streak/share').kind, 'article');
});

test('Forecast, History, and Calendar reserve their real content blocks, not the same generic panel', () => {
  const draw = path => renderSkeletonLayout(routeSkeleton(path).layout);
  assert.match(draw('/forecast'), /skel-metrics--5[\s\S]*?skel-forecast-form[\s\S]*?skel-block--textarea[\s\S]*?skel-forecast-open[\s\S]*?skel-forecast-resolved[\s\S]*?skel-forecast-calibration/);
  assert.match(draw('/history'), /skel-trade-filters[\s\S]*?skel-chart-panel[\s\S]*?skel-history-outcomes[\s\S]*?skel-history-trades[\s\S]*?skel-table-row/);
  assert.match(draw('/calendar'), /skel-calendar-panel[\s\S]*?skel-weekdays[\s\S]*?skel-calendar-agenda/);
  assert.match(draw('/coach'), /skel-coach-threads[\s\S]*?skel-coach-conversation[\s\S]*?skel-compose/);
  assert.match(draw('/notifications'), /skel-inbox[\s\S]*?skel-notification-types/);
  assert.match(draw('/admin/users'), /skel-admin-users[\s\S]*?skel-table-row/);
});

test('Payments and receipts loads payment rows before billing details without changing other tabs', () => {
  for (const path of ['/subscriptions', '/subscriptions/', '/billing', '/settings/billing']) {
    assert.equal(routeSkeleton(path, '?from=reports', '#invoices').layout, 'billingPayments');
  }
  for (const hash of ['', '#plans', '#usage', '#unknown']) {
    assert.equal(routeSkeleton('/subscriptions', '', hash).layout, 'billing');
  }
  assert.equal(routeSkeleton('/admin/billing', '', '#invoices').layout, 'adminBilling');
  const markup = renderSkeletonLayout('billingPayments');
  assert.match(markup, /skel-payment-topbar[\s\S]*?skel-payment-history[\s\S]*?skel-payment-identity[\s\S]*?skel-payment-status[\s\S]*?skel-receipt-actions[\s\S]*?skel-billing-details[\s\S]*?skel-billing-form/);
  assert.equal(markup.match(/skel-block--input/g).length, 3);
  assert.doesNotMatch(markup, /skel-price-cards|skel-table-row|<button/);
});

test('hard-load script and later navigation share the same route, subview and geometry', () => {
  const context = runInNewContext(startupSkeletonModel() + ';({pickRouteSkeleton, skeletonRouteMap, createSkeletonMarkup})', { URLSearchParams });
  for (const [path,query,hash,expected] of [
    ['/forecast/', '', '', 'forecast'], ['/messages', '', '', 'messages'], ['/messages', '?chat=123', '', 'messageThread'],
    ['/journal', '', '#review', 'journalReview'], ['/journal', '?tradeId=123', '', 'journalReview'],
    ['/journal', '?tradeId=123', '#log', 'journal'], ['/clubs/example', '', '', 'clubs'],
    ['/admin/billing/', '', '', 'adminBilling'],
    ['/subscriptions', '', '', 'billing'], ['/subscriptions/', '', '#usage', 'billing'],
    ['/subscriptions', '?from=reports', '#invoices', 'billingPayments'],
  ]) {
    const initial = context.pickRouteSkeleton(context.skeletonRouteMap, path, query, hash);
    const mounted = routeSkeleton(path, query, hash);
    assert.equal(initial.layout, expected);
    assert.equal(initial.layout, mounted.layout);
    assert.equal(initial.kind, mounted.kind);
    assert.equal(context.createSkeletonMarkup().layouts[initial.layout](), renderSkeletonLayout(mounted.layout));
  }
  assert.equal(context.skeletonRouteMap['/forecast'].label, routeLayouts['/forecast'].label);
});
