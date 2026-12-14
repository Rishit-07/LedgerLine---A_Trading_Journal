import test from 'node:test';
import assert from 'node:assert/strict';
import { signIpn, verifyIpn, classify, createInvoice, getPayment, ipnUrl, nowpaymentsReady } from '../src/nowpayments.js';
import { priceFor, PRICES } from '../src/billing-config.js';

const env = { NOWPAYMENTS_API_KEY: 'key', NOWPAYMENTS_IPN_SECRET: 'secret', PUBLIC_APP_URL: 'https://app.example' };
const reply = (body, status = 200) => async (url, init) => { reply.last = { url, init }; return { ok: status < 400, status, text: async () => JSON.stringify(body) }; };
const done = { payment_id: 5, order_id: 'o1', payment_status: 'finished', price_amount: 4.99, price_currency: 'usd', pay_amount: 10, actually_paid: 10 };

test('an update is trusted only if its signature covers the body (keys sorted, nested too) and uses our secret', () => {
  const payload = { payment_id: 5, order_id: 'o1', payment_status: 'finished', fee: { currency: 'usdttrc20', depositFee: 0 }, price_amount: 4.99 };
  const sig = signIpn('secret', payload);
  assert.match(sig, /^[0-9a-f]{128}$/);
  assert.ok(verifyIpn({ price_amount: 4.99, fee: { depositFee: 0, currency: 'usdttrc20' }, payment_status: 'finished', order_id: 'o1', payment_id: 5 }, { 'x-nowpayments-sig': sig }, env), 'key order does not matter');
  assert.equal(verifyIpn({ ...payload, payment_status: 'waiting' }, { 'x-nowpayments-sig': sig }, env), false);
  assert.equal(verifyIpn(payload, { 'x-nowpayments-sig': signIpn('wrong', payload) }, env), false);
  assert.equal(verifyIpn(payload, { 'x-nowpayments-sig': 'abc' }, env), false);
  assert.equal(verifyIpn(payload, {}, env), false);
  assert.equal(verifyIpn(payload, { 'x-nowpayments-sig': sig }, { ...env, NOWPAYMENTS_IPN_SECRET: '' }), false);
});
test('only a finished payment for our order, at our price, paid in full, is credited', () => {
  assert.equal(classify(done, 'o1', 499).state, 'paid');
  assert.equal(classify({ ...done, order_id: 'other' }, 'o1', 499).state, 'ignore');
  assert.equal(classify(null, 'o1', 499).state, 'ignore');
  assert.equal(classify({ ...done, price_amount: 1 }, 'o1', 499).state, 'needs_review');
  assert.equal(classify({ ...done, price_currency: 'eur' }, 'o1', 499).state, 'needs_review');
  assert.equal(classify({ ...done, actually_paid: 9 }, 'o1', 499).state, 'needs_review');
  assert.equal(classify({ ...done, actually_paid: 12 }, 'o1', 499).state, 'paid', 'paying a little more is fine');
});
test('a finished payment with incomplete accounting is held for review', () => {
  for (const fields of [
    { pay_amount: undefined }, { pay_amount: 0 }, { pay_amount: true },
    { actually_paid: undefined }, { actually_paid: 'unavailable' },
    { price_amount: '4.989' },
  ]) assert.equal(classify({ ...done, ...fields }, 'o1', 499).state, 'needs_review');
  assert.equal(classify({ ...done, price_amount: '4.99', pay_amount: '10', actually_paid: '10.0' }, 'o1', 499).state, 'paid');
});
test('every other status moves the order along but never credits it', () => {
  for (const [status, state] of [['waiting', 'waiting'], ['confirming', 'confirming'], ['confirmed', 'confirming'], ['sending', 'confirming'], ['partially_paid', 'underpaid'], ['expired', 'expired'], ['failed', 'failed'], ['refunded', 'needs_review'], ['mystery', 'needs_review']]) assert.equal(classify({ ...done, payment_status: status, actually_paid: 0 }, 'o1', 499).state, state, status);
});
test('an invoice is priced in USD, fixed rate, and the link must be a NOWPayments page', async () => {
  const good = reply({ id: '4522', invoice_url: 'https://nowpayments.io/payment/?iid=4522', price_amount: '4.99' });
  const made = await createInvoice(env, good, { order: 'o1', cents: 499, title: 'Ledgerline Pro' });
  assert.deepEqual(made, { id: '4522', link: 'https://nowpayments.io/payment/?iid=4522' });
  const sent = JSON.parse(reply.last.init.body);
  assert.deepEqual([sent.price_amount, sent.price_currency, sent.order_id, sent.is_fixed_rate], [4.99, 'usd', 'o1', true]);
  assert.equal(sent.ipn_callback_url, 'https://app.example/api/billing/nowpayments/webhook');
  assert.equal(reply.last.init.headers['x-api-key'], 'key');
  assert.equal(reply.last.url, 'https://api.nowpayments.io/v1/invoice');
  await assert.rejects(createInvoice(env, reply({ id: '1', invoice_url: 'https://evil.example/pay' }), { order: 'o1', cents: 499 }));
  await assert.rejects(createInvoice(env, reply({ id: '1', invoice_url: 'https://nowpayments.io.evil.example/pay' }), { order: 'o1', cents: 499 }));
  await assert.rejects(createInvoice(env, reply({ id: '1', invoice_url: 'https://nowpayments.io/payment/?iid=1', price_amount: '1.00' }), { order: 'o1', cents: 499 }));
  await assert.rejects(createInvoice(env, reply({ message: 'bad key' }, 401), { order: 'o1', cents: 499 }));
});
test('a payment lookup returns null for an unknown payment and throws when NOWPayments is down', async () => {
  assert.equal((await getPayment(env, reply(done), 5)).payment_status, 'finished');
  assert.equal(reply.last.url, 'https://api.nowpayments.io/v1/payment/5');
  assert.equal(await getPayment(env, reply({ message: 'not found' }, 404), 5), null);
  await assert.rejects(getPayment(env, reply({}, 503), 5));
  await assert.rejects(getPayment(env, reply({ ...done, payment_id: 6 }), 5), /different payment ID/);
});
test('checkout needs both keys and an https address; the update address follows the public address', () => {
  assert.equal(nowpaymentsReady(env), true);
  assert.equal(nowpaymentsReady({ ...env, NOWPAYMENTS_IPN_SECRET: '' }), false);
  assert.equal(nowpaymentsReady({ ...env, PUBLIC_APP_URL: 'http://app.example' }), false);
  assert.equal(ipnUrl(env), 'https://app.example/api/billing/nowpayments/webhook');
});
test('first payment full price, second 30% off, then full price again', () => {
  assert.deepEqual(priceFor('pro', 1, 0), { cents: PRICES.pro.monthly, intro: 0 });
  assert.deepEqual(priceFor('pro', 1, 1), { cents: PRICES.pro.intro, intro: 1 });
  assert.deepEqual(priceFor('pro', 1, 2), { cents: PRICES.pro.monthly, intro: 0 });
  assert.deepEqual(priceFor('mentor', 12, 1), { cents: Math.round(PRICES.mentor.yearly * .7), intro: 1 });
  assert.equal(priceFor('pro', 2, 0), null);
  assert.equal(priceFor('free', 1, 0), null);
});

test('failed or expired payments with provider-confirmed funds require review, never credit', () => {
  for (const status of ['failed', 'expired']) {
    for (const value of [10, '0.00024072', '2.4e-8']) {
      const result = classify({ ...done, payment_status: status, actually_paid: value }, 'o1', 499);
      assert.equal(result.state, 'needs_review');
      assert.match(result.note, /reported funds received/);
    }
    for (const value of [0, '0', undefined, 'unknown']) {
      assert.equal(classify({ ...done, payment_status: status, actually_paid: value }, 'o1', 499).state, status);
    }
  }
});
