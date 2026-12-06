import test from 'node:test';
import assert from 'node:assert/strict';
import { readTradeCsv } from '../src/pages/trade-csv.js';

test('expanded Trade History exports keep original CSV import behavior and cannot set provenance', async () => {
  const time = new Date(Date.now() - 60_000).toISOString();
  const fields = 'Date,Symbol,Market,Side,Setup,Result R';
  const row = time + ',EURUSD,forex,long,,1';
  const input = text => ({ size: text.length, text: async () => text });
  const old = await readTradeCsv(input(fields + '\n' + row));
  const expanded = await readTradeCsv(input(fields + ',Closed at,Source,Imported at\n' +
    row + ',' + time + ',MetaTrader live sync,' + time));
  assert.deepEqual(expanded, old);
  assert.equal('tradeSource' in expanded[0], false);
  await assert.rejects(readTradeCsv(input(fields + ',Closed at,Source,Imported at\n' + row)), /Check row 2/);
});
