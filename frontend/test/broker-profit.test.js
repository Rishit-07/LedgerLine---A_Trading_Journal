import assert from 'node:assert/strict';
import test from 'node:test';
import { dashboardMonthCash, formatBrokerAmount, monthlyBrokerProfitText } from '../src/pages/broker-profit.js';

test('broker amounts preserve signed cash and zero without guessing the currency', () => {
  assert.match(formatBrokerAmount(-12.5,'USD'), /-USD\s12\.50/);
  assert.match(formatBrokerAmount(0,'EUR'), /EUR\s0\.00/);
  assert.equal(formatBrokerAmount(12.5), '12.5 (currency not supplied)');
  assert.equal(formatBrokerAmount(null,'USD'), null);
  assert.equal(monthlyBrokerProfitText([{currency:'USD',profit:12,count:2},{currency:'EUR',profit:4,count:1},{profit:20,count:1}]).length,2);
});

test('dashboard headline uses broker USD P&L, not R or a combined currency balance', () => {
  const result = dashboardMonthCash([
    { currency: 'EUR', profit: 50, count: 3 },
    { currency: 'USD', profit: -896.70, count: 11 },
    { profit: 99, count: 2 },
  ], 21);
  assert.equal(result.value, '-$896.70');
  assert.equal(result.tone, 'negative');
  assert.match(result.note, /before separate charges.*11 of 21 closed trades/);
  assert.match(result.others, /^EUR\s50\.00/);
  assert.match(result.label, /USD$/);
});

test('dashboard cash does not guess a currency or treat missing cash as zero', () => {
  assert.match(dashboardMonthCash([], 0).note, /No closed trades/);
  assert.equal(dashboardMonthCash([{ profit: 42, count: 1 }], 1).value, '—');
  assert.match(dashboardMonthCash(undefined, 3).note, /No broker-reported cash/);
  assert.equal(dashboardMonthCash([{ currency: 'USD', profit: 0, count: 1 }], 1).value, '$0.00');
  const tiny = dashboardMonthCash([{ currency: 'USD', profit: -0.001, count: 1 }], 1);
  assert.equal(tiny.value, '$0.00');
  assert.equal(tiny.tone, 'neutral');
  const eur = dashboardMonthCash([{ currency: 'EUR', profit: 12.5, count: 1 }], 1);
  assert.match(eur.value, /^\+EUR\s12\.50$/);
  assert.equal(eur.tone, 'positive');
});
