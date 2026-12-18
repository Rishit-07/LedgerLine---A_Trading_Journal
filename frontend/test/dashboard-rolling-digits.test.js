import test from 'node:test';
import assert from 'node:assert/strict';
import { metricReels } from '../src/microinteractions.js';
import { paintDashboardHeadline } from '../src/pages/dashboard-report-net.js';

const actualOnly = { actualOnly: true };
const finalText = cells => cells.map(cell => typeof cell === 'string' ? cell : cell.to).join('');

test('signed currency, grouping, decimal places and suffix stay exact', () => {
  const value = '-$1,23,456.70';
  const cells = metricReels(value, '-$1,23,451.75', actualOnly);
  assert.equal(finalText(cells), value);
  assert.deepEqual(cells.filter(cell => typeof cell === 'object'), [
    { from: 1, to: 6 }, { from: 5, to: 0 },
  ]);
  assert.equal(finalText(metricReels('-1.25R', '+0.75R', actualOnly)), '-1.25R');
});

test('first, sign, shape and currency changes enter from blank, never old digits or synthetic zero', () => {
  const opening = metricReels('+$12.43', undefined, actualOnly);
  assert.ok(opening.filter(cell => typeof cell === 'object').every(cell => cell.from === null));
  for (const [after, before] of [
    ['100%', '99%'], ['1,001', '999'], ['999', '1,001'], ['1.05', '1.5'],
    ['+$1,023.75', '-$9,847.25'], ['-$1,023.75', '+$9,847.25'],
  ]) {
    const reels = metricReels(after, before, actualOnly);
    assert.equal(finalText(reels), after);
    assert.ok(reels.filter(cell => typeof cell === 'object').every(cell => cell.from === null));
    assert.equal(reels.filter(cell => typeof cell === 'object').length, after.replace(/\D/g, '').length);
  }
  const currencyChange = metricReels('-EUR 12.43', '-$12.43', actualOnly);
  assert.equal(finalText(currencyChange), '-EUR 12.43');
  assert.ok(currencyChange.filter(cell => typeof cell === 'object').every(cell => cell.from === null));
});

test('missing values and separate-currency summaries stay static', () => {
  assert.equal(metricReels('—', '12%', actualOnly), null);
  assert.equal(metricReels('$22.04 · EUR 82.74', '$19.24', actualOnly), null);
  assert.ok(metricReels('24.9%', '24.9%', actualOnly).every(cell => typeof cell === 'string'));
});

test('dashboard paint retains exact signed statement text and no-ops on unrelated redraws', () => {
  const elements = new Map();
  const page = { querySelector(selector) {
    if (!elements.has(selector)) elements.set(selector, {
      dataset: {},
      writes: 0,
      get textContent() { return this.text ?? ''; },
      set textContent(value) { this.text = value; this.writes++; },
    });
    return elements.get(selector);
  } };
  const data = { latestStatementNet: { currency: 'USD', netProfit: -1200.5 } };
  paintDashboardHeadline(page, data);
  const node = page.querySelector('[data-month-result]');
  assert.equal(node.textContent, '-$1,200.50');
  assert.equal(node.dataset.resultTone, 'negative');
  paintDashboardHeadline(page, { ...data, displayName: 'Example' });
  assert.equal(node.writes, 1);
  paintDashboardHeadline(page, { latestStatementNet: { currency: 'USD', netProfit: 1724 } });
  assert.equal(node.textContent, '+$1,724.00');
  assert.equal(node.writes, 2);
});
