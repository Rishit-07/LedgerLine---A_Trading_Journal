import assert from 'node:assert/strict';
import test from 'node:test';
import {importReceipt,tradeHistoryState} from '../src/pages/trade-state.js';
import {parseBrokerCsv,mapBrokerCsv} from '../src/features/metatrader/broker-csv-parser.js';
import {renderSkeletonLayout} from '../src/skeleton-layouts.js';

test('offline without loaded trades never implies that the account has no trades',()=>{
  assert.equal(tradeHistoryState({online:false,total:0,visible:0}),'offline');
  assert.equal(tradeHistoryState({online:false,total:2,visible:2}),'ready');
});
test('empty account is separate from zero filter matches and bounded history',()=>{
  assert.equal(tradeHistoryState({online:true,total:0,visible:0}),'empty');
  assert.equal(tradeHistoryState({online:true,total:2,visible:0}),'filtered');
  assert.equal(tradeHistoryState({online:true,total:2,visible:1,hasOlder:true}),'limited');
});
test('the import receipt states added and duplicate counts separately, including zero',()=>{
  assert.equal(importReceipt(1,2),'1 trade imported. 2 duplicates skipped.');
  assert.equal(importReceipt(0,1),'0 trades imported. 1 duplicate skipped.');
});
test('a missing close time identifies the source row before any server call',()=>{
  const parsed=parseBrokerCsv('ID,Symbol,Side,Open,Close,Net\nabc,EURUSD,BUY,2026-01-02T10:00Z,,4','comma');
  assert.throws(()=>mapBrokerCsv(parsed,{mapping:{id:0,symbol:1,side:2,open:3,close:4,net:5},market:'forex',offset:'embedded',decimal:'dot',currency:'USD'}),/Row 2: close time is missing/);
});
test('Trade History skeleton has its own table layout',()=>{
  assert.match(renderSkeletonLayout('history'),/skel-history-table/);
  assert.doesNotMatch(renderSkeletonLayout('mistake'),/skel-history-table/);
});
