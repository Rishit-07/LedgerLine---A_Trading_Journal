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

test('cash export preserves manual net and closing date without claiming broker provenance',async()=>{
  const opened=new Date(Date.now()-30*60_000).toISOString(),closed=new Date(Date.now()-20*60_000).toISOString();
  const header='Date,Symbol,Market,Side,Setup,Result R,Closed at,Source,Imported at,Cash P&L,Cash Currency,Cash Basis';
  const one=new File([[header,[opened,'EURUSD','forex','long','','',closed,'Journal or CSV','',0,'USD','Manual net'].join(',')].join('\n')],'trades.csv');
  const [trade]=await readTradeCsv(one);
  assert.equal(trade.closedAt,closed);
  assert.deepEqual(trade.manualCash,{amount:0,currency:'USD'});
  assert.equal(trade.result,null);
  assert.equal(trade.tradeSource,undefined);
  const broker=new File([[header,[opened,'EURUSD','forex','long','','',closed,'MetaTrader report','',15,'USD','After recorded broker charges'].join(',')].join('\n')],'broker.csv');
  await assert.rejects(readTradeCsv(broker),/original MetaTrader report/);
});
