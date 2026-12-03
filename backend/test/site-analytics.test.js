import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { createSiteAnalytics } from '../src/site-analytics.js';

const START = Date.parse('2026-12-03T01:15:00Z');
const response = () => ({ writeHead(code, headers) { Object.assign(this, { code, headers }); }, end(body) { this.body = body && JSON.parse(body); } });
async function view(analytics, data, headers = {}) {
  const request = Readable.from([Buffer.from(JSON.stringify(data))]);
  const res = response();
  request.headers = { 'content-type': 'application/json', ...headers };
  await analytics.handlePageView(request, res);
  return res.code;
}
function read(analytics, days = '', health) {
  const res = response();
  analytics.handleAnalytics({ url: '/api/admin/analytics' + (days ? '?days='+days : '') }, res, health);
  return res;
}
test('only canonical views are counted, no account or private URL is accepted', async () => {
  const analytics = createSiteAnalytics({ now: () => START });
  assert.equal(await view(analytics, { route: '/dashboard' }), 204);
  assert.equal(await view(analytics, { route: '/p/*' }), 204);
  for (const value of [null, ['/dashboard'], { route: '/p/private-slug' }, { route: '/history?tradeId=42' }, { route: '/admin' }, { route: '/dashboard', uid: 'no' }]) {
    assert.equal(await view(analytics, value), 400);
  }
  for (const site of ['same-site', 'cross-site']) assert.equal(await view(analytics, { route: '/about' }, { 'sec-fetch-site': site }), 403);
  assert.equal(await view(analytics, { route: 'x'.repeat(300) }), 413);
  assert.equal(await view(analytics, { route: '/about' }, { 'content-type': 'text/plain' }), 415);
  const { body } = read(analytics, 1);
  assert.equal(body.totals.pageViews, 2);
  assert.deepEqual(body.pages, [{ route: '/dashboard', views: 1 }, { route: '/p/*', views: 1 }]);
  assert.equal(body.totals.p95Ms, null);
});
test('API metrics separate statuses, bucket private paths, omit telemetry itself, and preserve timing', () => {
  const analytics = createSiteAnalytics({ now: () => START });
  analytics.registerApiRoutes(['/api/dashboard','/api/trades']);
  for (const [method,path,status,latencyMs] of [
    ['GET','/api/dashboard?session=no',200,7], ['GET','/api/dashboard',503,38],
    ['POST','/api/trades',422,122], ['garbage','/api/missing/user-private',404,3],
    ['GET','/api/admin/analytics?days=1',200,40], ['POST','/api/analytics/page-view',204,30],
    ['GET','/public',404,9], ['GET','/api/dashboard',503,-1],
  ]) analytics.observeApi({ method,path,status,latencyMs });
  const { body } = read(analytics, 1, { database: 'ok', checkedAt: new Date(START).toISOString() });
  assert.deepEqual(body.totals,{ pageViews:0,apiRequests:4,serverErrors:1,clientErrors:2,p95Ms:200 });
  assert.deepEqual(body.daily,[{ day:'2026-12-03',pageViews:0,apiRequests:4,serverErrors:1 }]);
  assert.deepEqual(body.endpoints[0], { method:'GET',route:'/api/dashboard',requests:2,serverErrors:1,clientErrors:0,p95Ms:50,lastStatus:503,lastSeenAt:new Date(START).toISOString() });
  assert.ok(body.endpoints.some(r => r.route==='/api/(unmatched)' && r.method==='OTHER'));
  assert.doesNotMatch(JSON.stringify(body),/private|session=/);
  assert.equal(body.health.database,'ok');
});
test('retention and cardinality cap preserve total counts without promising historical data', async () => {
  let time=START;
  const analytics=createSiteAnalytics({ now:()=>time,maxBuckets:1,topEndpoints:1 });
  analytics.registerApiRoutes(['/api/dashboard','/api/trades']);
  await view(analytics,{route:'/about'});
  for(const path of ['/api/dashboard','/api/trades'])analytics.observeApi({method:'GET',path,status:500,latencyMs:1});
  const { body }=read(analytics);
  assert.equal(body.windowDays,7); assert.equal(body.daily.length,7);
  assert.equal(body.totals.apiRequests,2); assert.equal(body.endpoints.length,1);
  assert.equal(body.truncated,true); assert.equal(read(analytics,'07').code,400);
  time+=30*86400000;
  const later=read(analytics,30).body;
  assert.equal(later.collectionStartedAt,new Date(START).toISOString());
  assert.equal(later.totals.pageViews,0); assert.equal(later.totals.apiRequests,0);
  assert.equal(later.daily.length,30); assert.equal(later.health.database,'unknown');
});
