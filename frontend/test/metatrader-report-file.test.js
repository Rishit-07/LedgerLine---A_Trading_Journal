import test from 'node:test';
import assert from 'node:assert/strict';
import { readMetaTraderReport } from '../src/features/metatrader/report-file.js';

const report='<tr><th>Profit</th><td>€150.00</td></tr>';
const utf16=Buffer.from(report,'utf16le');
for(const [encoding,bytes] of [
  ['UTF-8',Buffer.from(report)],
  ['UTF-8 with BOM',Buffer.from('\uFEFF'+report)],
  ['UTF-16 LE with BOM',Buffer.concat([Buffer.from([0xff,0xfe]),utf16])],
  ['UTF-16 BE with BOM',Buffer.concat([Buffer.from([0xfe,0xff]),Buffer.from(utf16).swap16()])],
]){
  test('decodes a MetaTrader report in '+encoding,async()=>{
    assert.equal(await readMetaTraderReport(new Blob([bytes])),report);
  });
}
