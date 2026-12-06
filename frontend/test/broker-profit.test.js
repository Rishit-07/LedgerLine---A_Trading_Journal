import assert from 'node:assert/strict';
import test from 'node:test';
import { formatBrokerAmount, monthlyBrokerProfitText } from '../src/pages/broker-profit.js';

test('broker amounts preserve signed cash and zero without guessing the currency', () => {
  assert.match(formatBrokerAmount(-12.5,'USD'), /-USD\s12\.50/);
  assert.match(formatBrokerAmount(0,'EUR'), /EUR\s0\.00/);
  assert.equal(formatBrokerAmount(12.5), '12.5 (currency not supplied)');
  assert.equal(formatBrokerAmount(null,'USD'), null);
  assert.equal(monthlyBrokerProfitText([{currency:'USD',profit:12,count:2},{currency:'EUR',profit:4,count:1},{profit:20,count:1}]).length,2);
});
