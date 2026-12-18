import test from 'node:test';
import assert from 'node:assert/strict';
import { metricReels } from '../src/microinteractions.js';
import { paintDashboardHeadline } from '../src/pages/dashboard-report-net.js';

const actualOnly = { actualOnly: true };
const finalText = cells => cells.map(cell => typeof cell === 'string' ? cell : cell.to).join('');

test('signed currency, grouping, decimal places and suffix stay exact', () => {
  const value = '-$1,23,456.70';
  const cells = metricReels(value, '+$1,23,451.75', actualOnly);
  assert.equal(finalText(cells), value);
  assert.deepEqual(cells.filter(cell => typeof cell === 'object'), [
    { from: 1, to: 6 }, { from: 5, to: 0 },
  ]);
  assert.equal(finalText(metricReels('-1.25R', '+0.75R', actualOnly)), '-1.25R');
});

test('initial, new places and currency changes enter from blank, never a synthetic zero', () => {
  const opening = metricReels('+$12.43', undefined, actualOnly);
  assert.ok(opening.filter(cell => typeof cell === 'object').every(cell => cell.from === null));
  assert.deepEqual(metricReels('100%', '99%', actualOnly)[1], { from: null, to: 1 });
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
