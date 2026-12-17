import test from 'node:test';
import assert from 'node:assert/strict';
import { createTwoStepWelcomeHandler } from '../src/two-step-welcome.js';

const run = async (handler) => {
  let status, payload;
  await handler({}, { writeHead(code) { status = code; }, end(body) { payload = JSON.parse(body); } });
  return [status, payload];
};

test('the handler only claims for its own authenticated account and returns a card only to the winning claim', async () => {
  let rowCount = 1;
  const pool = { query: async (sql, params) => {
    assert.match(sql, /a\.workspace_tours_seen IS NOT NULL/);
    assert.match(sql, /NOT \('account:two-step-welcome' = ANY/);
    assert.match(sql, /NOT a\.dashboard_tour_pending/);
    assert.match(sql, /p\.onboarded_at IS NOT NULL/);
    assert.match(sql, /m\.enabled_at IS NOT NULL/);
    assert.deepEqual(params, ['verified']);
    return { rowCount: rowCount-- > 0 ? 1 : 0 };
  }};
  const handler = createTwoStepWelcomeHandler(pool, async () => ({ uid: 'verified' }), () => true);
  assert.deepEqual(await run(handler), [200, { show: true }]);
  assert.deepEqual(await run(handler), [200, { show: false }]);
});

test('unauthenticated or unavailable accounts do not access the welcome claim', async () => {
  const pool = { query: () => assert.fail('unexpected query') };
  assert.deepEqual(await run(createTwoStepWelcomeHandler(pool, async () => null)), [undefined, undefined]);
  assert.deepEqual(await run(createTwoStepWelcomeHandler(pool, async () => ({ uid: 'reviewer' }), () => false)), [200, { show: false }]);
});
