import { validCashCurrency } from '../../src/config/trade-cash.js';

export function manualCashValue(value) {
  if (value == null) return null;
  if (!validCashCurrency(value.currency) || !Number.isFinite(value.amount) || Math.abs(value.amount) >= 1e12)
    throw Object.assign(new Error('Enter a valid cash amount and currency.'), { status:400 });
  return JSON.stringify({amount:value.amount,currency:value.currency});
}
