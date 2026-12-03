import assert from 'node:assert/strict';
import test from 'node:test';
import { dashboardTickerItems } from '../src/pages/dashboard-ticker.js';

test('ticker displays only current-account fields and uses signed numbers', () => {
  const sample = {
    winRate: 63, average: -0.3, dailyLoss: 1, dailyLossLimit: 2, traderScore: { value: 74 },
    rulesFollowed: 88, streak: 12,
    breakdown: { setup: [{ label: 'Other', average: 2 }, { label: 'Opening range', average: 0.9 }] },
    recentTrades: [
      { result: 2, journaled: false },
      { result: -1, journaled: true },
      { result: null, journaled: false },
    ],
  };
  assert.deepEqual(dashboardTickerItems(sample, 13), [
    { label: 'Win rate', value: '63%', tone: 'neutral' },
    { label: 'Average', value: '-0.3R', tone: 'negative' },
    { label: 'Risk used', value: '1 of 2R', tone: 'neutral' },
    { label: 'Opening range', value: '+0.9R', tone: 'positive' },
    { label: 'Trader Score', value: '74', tone: 'neutral' },
    { label: 'Recent to review', value: '1 trade', tone: 'neutral' },
    { label: 'Rules followed', value: '88%', tone: 'neutral' },
    { label: 'Journal streak', value: '13 days', tone: 'neutral' },
  ]);
});

test('ticker omits unknown metrics without fabricating activity and keeps known zeroes', () => {
  assert.deepEqual(dashboardTickerItems({ average: null, rulesFollowed: null, recentTrades: [{result: 1}] }), []);
  const items = dashboardTickerItems({ dailyLoss: 0, dailyLossLimit: 2, streak: 0 });
  assert.deepEqual(items.map(item => item.value), ['0 of 2R', '0 days']);
});
