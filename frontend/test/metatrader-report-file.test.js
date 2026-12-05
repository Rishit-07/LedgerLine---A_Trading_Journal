import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readMetaTraderReport } from '../src/features/metatrader/report-file.js';

test('MetaTrader report upload decodes standard UTF-8 and BOM-marked Windows reports', async () => {
  const report = '<html><tr>Positions · EURUSD</tr></html>';
  const le = Buffer.from(report, 'utf16le');
  const be = Buffer.from(le).swap16();
  for (const bytes of [Buffer.from(report), Buffer.concat([Buffer.from([255, 254]), le]),
    Buffer.concat([Buffer.from([254, 255]), be])]) {
    assert.equal(await readMetaTraderReport(new Blob([bytes])), report);
  }
});
