import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { sampleTrade, sampleResult } from '../src/pages/landing-sample-trade.js';

test('the landing trade outcome matches its one-unit risk and target exit', () => {
  const { entry, stop, exit } = sampleTrade;
  assert.equal(entry - stop, 1);
  assert.equal(exit - entry, 2);
  assert.equal(sampleResult, '+2R');
});
