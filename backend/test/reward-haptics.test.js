import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createRewardsApi } from '../src/rewards.js';

test('only a newly issued voucher appears in the reward haptic signal', {
  skip: !process.env.STREAK_TEST_DATABASE_URL,
}, async () => {
  const pool = new pg.Pool({connectionString:process.env.STREAK_TEST_DATABASE_URL});
  const uid = 'reward-haptic-' + randomUUID();
  try {
    await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1)',[uid]);
    const { handler } = createRewardsApi(pool,{ authenticate: async () => ({ uid }) });
    const load = async () => {
      const out = {};
      await handler({method:'GET',url:'/api/rewards'},{writeHead(code){out.code=code;},end(body){out.data=JSON.parse(body);}});
      assert.equal(out.code,200);
      return out.data;
    };
    assert.equal((await load()).newlyUnlocked,undefined);
    await pool.query("INSERT INTO badges_earned(user_id,badge_key) VALUES($1,'streak-30')",[uid]);
    const issued = await load();
    assert.equal(issued.vouchers[0].status,'available');
    assert.deepEqual(issued.newlyUnlocked,[issued.vouchers[0].id]);
    assert.equal((await load()).newlyUnlocked,undefined);
  } finally {
    await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=$1',[uid]);
    await pool.end();
  }
});
