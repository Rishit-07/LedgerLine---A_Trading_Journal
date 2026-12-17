import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { createBillingApi } from '../src/report-billing.js';
import { signIpn } from '../src/nowpayments.js';

const env = { NOWPAYMENTS_API_KEY: 'key', NOWPAYMENTS_IPN_SECRET: 'secret', PUBLIC_APP_URL: 'https://app.example' };
const order = { id: 'o1', user_id: 'u1', plan: 'pro', months: 1, price_usd_cents: 499, provider_ref: 'inv1', provider_payment_id: null, paid_until: null, payment_state: 'waiting', needs_review: false, method: 'Crypto', recipient: 'a@b.co', term: 'monthly', intro_months: 0 };
const payment = (over = {}) => ({ payment_id: 5, order_id: 'o1', payment_status: 'finished', price_amount: 4.99, price_currency: 'usd', pay_amount: 10, actually_paid: 10, ...over });

/** Runs one signed update through the handler. `held` is what NOWPayments says the payment really is. */
async function deliver(event, { held = payment(), sign = true, seen = false, status404 = false, recorded = new Set(), raw = JSON.stringify(event), upperSignature = false } = {}) {
  const writes = [], stateUpdates = [];
  const answer = (sql, params = []) => {
    if (/FROM webhook_events/.test(sql)) {
      const ids = seen ? [params[0]] : params.filter(id => recorded.has(id));
      return { rowCount: ids.length, rows: ids.map(event_id => ({ event_id })) };
    }
    if (/INSERT INTO webhook_events/.test(sql)) recorded.add(params[0]);
    if (/SELECT id FROM report_checkouts WHERE id::text/.test(sql)) return params[0] === 'o1' ? { rows: [{ id: 'o1' }], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (/SELECT provider_payment_id,price_usd_cents/.test(sql)) return { rows: [{ provider_payment_id: null, price_usd_cents: 499, paid_until: null }], rowCount: 1 };
    if (/SELECT \* FROM report_checkouts WHERE id=\$1 FOR UPDATE/.test(sql)) return { rows: [{ ...order }], rowCount: 1 };
    if (/SET payment_state=\$2,needs_review=\$3/.test(sql)) stateUpdates.push(params);
    if (/greatest\(/.test(sql)) return { rows: [{ until: new Date('2027-01-01') }], rowCount: 1 };
    if (/INSERT INTO|UPDATE|SELECT pg_advisory/.test(sql)) writes.push(sql.replace(/\s+/g, ' ').slice(0, 100));
    return { rows: [{ id: 'x', n: 1, invoice_number: 'LL-1' }], rowCount: 1 };
  };
  const client = { query: async (sql, p) => answer(sql, p), release() {} };
  const pool = { query: async (sql, p) => answer(sql, p), connect: async () => client };
  const lookups = [];
  const fetcher = async (url) => { lookups.push(url); return status404 ? { ok: false, status: 404, text: async () => '{"message":"nope"}' } : { ok: true, status: 200, text: async () => JSON.stringify(held) }; };
  const api = createBillingApi(pool, { authenticate: async () => null, env, fetcher, now: () => new Date('2026-12-02T00:00:00Z') });
  const request = Readable.from([Buffer.from(raw)]); request.method = 'POST'; request.url = '/api/billing/nowpayments/webhook';
  request.headers = { 'x-nowpayments-sig': sign ? (upperSignature ? signIpn('secret', event).toUpperCase() : signIpn('secret', event)) : 'f'.repeat(128) };
  let status = 0; const response = { writeHead(c) { status = c; }, end() {} };
  await api.handler(request, response);
  return { status, writes, lookups, stateUpdates };
}
const update = (over = {}) => payment(over);
const credited = (w) => w.some((x) => /payment_state='paid'/.test(x));

test('a bad signature is refused and nothing is touched', async () => {
  const r = await deliver(update(), { sign: false });
  assert.equal(r.status, 401); assert.equal(r.writes.length, 0); assert.equal(r.lookups.length, 0);
});
test('a finished payment is credited only after we fetch it from NOWPayments', async () => {
  const r = await deliver(update());
  assert.equal(r.status, 200);
  assert.deepEqual(r.lookups, ['https://api.nowpayments.io/v1/payment/5']);
  assert.ok(credited(r.writes), r.writes.join('\n'));
});
test('an update that says finished while NOWPayments says otherwise gives no access', async () => {
  const r = await deliver(update(), { held: payment({ payment_status: 'waiting' }) });
  assert.equal(r.status, 200); assert.ok(!credited(r.writes));
});
test('a forged price in the update does not matter: the fetched payment decides', async () => {
  const r = await deliver(update({ price_amount: 4.99 }), { held: payment({ price_amount: 0.01 }) });
  assert.ok(!credited(r.writes));
  assert.ok(r.writes.some((w) => /needs_review/.test(w)), r.writes.join('\n'));
});
test('partly paid, underpaid or failed payments never credit', async () => {
  for (const held of [payment({ payment_status: 'partially_paid' }), payment({ payment_status: 'confirming' }), payment({ payment_status: 'failed' }), payment({ actually_paid: 1 })]) {
    const r = await deliver(update(), { held });
    assert.equal(r.status, 200); assert.ok(!credited(r.writes), JSON.stringify(held));
  }
});
test('a payment that is really for another order is ignored', async () => {
  const r = await deliver(update(), { held: payment({ order_id: 'someone-else' }) });
  assert.equal(r.status, 200); assert.ok(!credited(r.writes));
  const unknown = await deliver(update({ order_id: 'nope' }));
  assert.equal(unknown.status, 200); assert.equal(unknown.lookups.length, 0);
});
test('a repeated update is acknowledged without doing the work twice', async () => {
  const r = await deliver(update(), { seen: true });
  assert.equal(r.status, 200); assert.equal(r.lookups.length, 0);
});

test('a valid callback remains retryable when the provider lookup has not caught up', async () => {
  const first = await deliver(update(), { status404: true });
  assert.equal(first.status, 503);
  assert.ok(!credited(first.writes));
  assert.ok(!first.writes.some((x) => x.includes('INSERT INTO webhook_events')));
  const retry = await deliver(update());
  assert.equal(retry.status, 200);
  assert.ok(credited(retry.writes));
});

test('a different provider invoice is held for review even when order and amount match', async () => {
  const result = await deliver(update(), { held: payment({ invoice_id: 'different-invoice' }) });
  assert.equal(result.status, 200);
  assert.equal(credited(result.writes), false);
  assert.match(result.writes.join(' '), /needs_review/);
});

test('checkout rejects malformed requests before opening a transaction or invoice', async () => {
  const api = createBillingApi({
    query() { assert.fail('No query expected'); },
    connect() { assert.fail('No transaction expected'); },
  }, {
    authenticate: async () => ({uid:'fixture'}), env,
    fetcher() { assert.fail('No provider call expected'); },
  });
  for (const [input, contentType, expected] of [
    ['{', 'application/json', 400], ['{}', 'text/plain', 415],
    ['null', 'application/json', 400], ['[]', 'application/json', 400],
    [JSON.stringify({plan:'pro',months:[1]}), 'application/json', 400],
    [JSON.stringify({plan:'pro',months:0}), 'application/json', 400],
    [JSON.stringify({plan:'pro',months:12,comment:'x'.repeat(2050)}), 'application/json', 413],
  ]) {
    const request = Readable.from([Buffer.from(input)]);
    Object.assign(request, {method:'POST',url:'/api/billing/checkout',headers:{'content-type':contentType}});
    let code;
    await api.handler(request, {writeHead(c){code=c;},end(){}});
    assert.equal(code, expected);
  }
});

test('a funded terminal failure enters the billing review queue without activating a plan', async () => {
  for (const status of ['failed', 'expired']) {
    const r = await deliver(update(), { held: payment({ payment_status: status, actually_paid: '0.0001' }) });
    assert.equal(r.status, 200);
    assert.equal(credited(r.writes), false);
    assert.deepEqual(r.stateUpdates, [['o1', 'needs_review', true, 'NOWPayments reported funds received, but the payment ' + status + '.']]);
    const unpaid = await deliver(update(), { held: payment({ payment_status: status, actually_paid: 0 }) });
    assert.equal(credited(unpaid.writes), false);
    assert.deepEqual(unpaid.stateUpdates, [['o1', status, false, null]]);
  }
});

test('a repeated signed update deduplicates across normal JSON serialization and signature casing', async () => {
  const event = update();
  const recorded = new Set();
  const first = await deliver(event, { recorded });
  assert.equal(first.status, 200);
  assert.equal(recorded.size, 1);
  const raw = JSON.stringify(Object.fromEntries(Object.entries(event).reverse()), null, 2);
  const retry = await deliver(event, { recorded, raw, upperSignature: true });
  assert.equal(retry.status, 200);
  assert.equal(retry.lookups.length, 0);
  assert.equal(recorded.size, 1);
});

test('an exact old duplicate is promoted to canonical dedupe without a payment lookup', async () => {
  const event = update();
  const raw = JSON.stringify(event);
  const recorded = new Set([createHash('sha256').update(raw).digest('hex')]);
  assert.equal((await deliver(event, { recorded })).lookups.length, 0);
  assert.equal(recorded.size, 2);
  assert.equal((await deliver(event, { recorded, raw: JSON.stringify(event, null, 2) })).lookups.length, 0);
});
