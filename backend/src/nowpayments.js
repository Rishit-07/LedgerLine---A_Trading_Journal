/* NOWPayments (crypto only). See docs/billing-nowpayments.md.
   Requests carry the merchant API key. Payment updates (IPN) are signed with HMAC-SHA512 over the body with its keys sorted.
   The IPN is only a nudge: before crediting, our server fetches the payment from NOWPayments and checks order, price and status. */
import { createHmac, timingSafeEqual } from 'node:crypto';

const API = 'https://api.nowpayments.io';
const amount = (value) => typeof value === 'number' || (typeof value === 'string' && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value))
  ? Number(value) : NaN;
const matchesUsd = (value, cents) => Number.isSafeInteger(cents) && cents > 0 && amount(value) === cents / 100;
export const nowpaymentsReady = (env) => Boolean(env.NOWPAYMENTS_API_KEY && env.NOWPAYMENTS_IPN_SECRET && /^https:\/\//.test(env.PUBLIC_APP_URL ?? ''));
export const ipnUrl = (env) => env.NOWPAYMENTS_IPN_URL || new URL('/api/billing/nowpayments/webhook', env.PUBLIC_APP_URL).href;
const appUrl = (env, path) => new URL(path, env.APP_URL || env.PUBLIC_APP_URL).href;
/** A test account uses NOWPAYMENTS_API_BASE=https://api-sandbox.nowpayments.io with its own keys. */
const base = (env) => (env.NOWPAYMENTS_API_BASE || API).replace(/\/$/, '');

async function call(env, fetcher, method, path, data) {
  const response = await fetcher(base(env) + path, {
    method,
    redirect: 'error',
    headers: { 'x-api-key': env.NOWPAYMENTS_API_KEY, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  const text = await response.text().catch(() => '');
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (!response.ok || !json) throw Object.assign(new Error('NOWPayments refused the request'), { status: response.status, detail: (json?.message || text).slice(0, 500) });
  return json;
}

/** Open a hosted invoice priced in USD. `order` is our order id, echoed back as order_id. The price is fixed when the customer picks a coin. */
export async function createInvoice(env, fetcher, { order, cents, title }) {
  const r = await call(env, fetcher, 'POST', '/v1/invoice', {
    price_amount: Number((cents / 100).toFixed(2)), price_currency: 'usd', order_id: String(order), order_description: title,
    ipn_callback_url: ipnUrl(env), success_url: appUrl(env, '/billing'), cancel_url: appUrl(env, '/billing'),
    is_fixed_rate: true, is_fee_paid_by_user: false,
  });
  let host = ''; try { const u = new URL(r.invoice_url); host = u.protocol === 'https:' ? u.hostname : ''; } catch { /* bad link */ }
  if (!r.id || !/(^|\.)nowpayments\.io$/.test(host)) throw new Error('Invalid invoice');
  // Never hand out a checkout whose total differs from the price we set.
  if (r.price_amount !== undefined && !matchesUsd(r.price_amount, cents)) throw new Error('Invoice total does not match the price');
  if (r.price_currency !== undefined && String(r.price_currency).toLowerCase() !== 'usd') throw new Error('Invoice currency does not match the order');
  if (r.order_id !== undefined && String(r.order_id) !== String(order)) throw new Error('Invoice order does not match');
  return { id: String(r.id), link: r.invoice_url };
}

/** The payment as NOWPayments holds it. Returns null when NOWPayments has no such payment. */
export async function getPayment(env, fetcher, paymentId) {
  try {
    const payment = await call(env, fetcher, 'GET', '/v1/payment/' + encodeURIComponent(paymentId));
    if (String(payment.payment_id) !== String(paymentId)) throw new Error('Payment lookup returned a different payment ID');
    return payment;
  }
  catch (error) { if (error.status === 404) return null; throw error; }
}

/** IPN signature: HMAC-SHA512 (hex) of the JSON body with its keys sorted at every level, keyed with the IPN secret. */
const sorted = (v, depth = 0) => {
  if (depth > 32) throw new TypeError('Payment update is too deeply nested');
  if (Array.isArray(v)) return v.map(value => sorted(value, depth + 1));
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k], depth + 1)]));
  return v;
};
export const signIpn = (secret, payload) => createHmac('sha512', secret).update(JSON.stringify(sorted(payload))).digest('hex');
export function verifyIpn(payload, headers, env) {
  const secret = env.NOWPAYMENTS_IPN_SECRET, sent = headers['x-nowpayments-sig'];
  if (!secret || typeof sent !== 'string' || !/^[0-9a-f]{128}$/i.test(sent.trim()) || !payload || typeof payload !== 'object') return false;
  try {
    const want = Buffer.from(signIpn(secret, payload)), got = Buffer.from(sent.trim().toLowerCase());
    return want.length === got.length && timingSafeEqual(want, got);
  } catch { return false; }
}

/** Map a payment fetched from NOWPayments to our states. Only `finished` for our order, at our price, paid in full, is credited.
    Anything unrecognised is held for review, never credited. */
export function classify(payment, orderId, expectedCents, invoiceId) {
  if (!payment || String(payment.order_id) !== String(orderId)) return { state: 'ignore' };
  const status = String(payment.payment_status ?? '').toLowerCase();
  if (invoiceId && payment.invoice_id!=null && String(invoiceId)!==String(payment.invoice_id))
    return { state: 'needs_review', note: 'Payment invoice does not match the order.' };
  if (status === 'finished') {
    const paid = amount(payment.actually_paid), due = amount(payment.pay_amount);
    if (String(payment.price_currency ?? '').toLowerCase() !== 'usd' || !matchesUsd(payment.price_amount, expectedCents)) return { state: 'needs_review', note: 'Payment price does not match the order.' };
    if (!Number.isFinite(paid) || !Number.isFinite(due) || due <= 0 || paid < 0) return { state: 'needs_review', note: 'Payment amounts are missing or invalid.' };
    if (paid < due) return { state: 'needs_review', note: 'Paid less than the amount due.' };
    const coin = String(payment.pay_currency ?? '').toUpperCase().slice(0, 12);
    return { state: 'paid', paid: Number.isFinite(paid) && coin ? `${paid} ${coin}` : null };
  }
  if (status === 'waiting') return { state: 'waiting' };
  if (['confirming', 'confirmed', 'sending'].includes(status)) return { state: 'confirming' };
  if (status === 'partially_paid') return { state: 'underpaid', note: 'Paid less than the amount due.' };
  if (status === 'expired' || status === 'failed') {
    const received = amount(payment.actually_paid);
    if (Number.isFinite(received) && received > 0)
      return { state: 'needs_review', note: 'NOWPayments reported funds received, but the payment ' + status + '.' };
    return { state: status };
  }
  if (status === 'refunded') return { state: 'needs_review', note: 'NOWPayments reports this payment as refunded.' };
  return { state: 'needs_review', note: 'Unknown NOWPayments status: ' + status.slice(0, 30) };
}
