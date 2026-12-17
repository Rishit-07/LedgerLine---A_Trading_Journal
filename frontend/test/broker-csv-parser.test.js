import assert from 'node:assert/strict';
import test from 'node:test';
import {parseBrokerCsv,mapBrokerCsv} from '../src/features/metatrader/broker-csv-parser.js';

const settings={mapping:{id:0,symbol:1,side:2,open:3,close:4,net:5,currency:6},market:'forex',offset:'embedded',decimal:'dot'};
const header='Trade ID,Asset,Action,Started,Completed,Net,CCY';

test('accepts arbitrary headers after mapping and converts explicit offsets without guessing risk',()=>{
 const text=header+'\n"a""b",EURUSD,BUY,2023-02-28 09:10+05:30,2023-02-28T10:20:01.07+05:30,-12.25000000,usd';
 const [out]=mapBrokerCsv(parseBrokerCsv(text,'comma'),settings);
 assert.deepEqual(out,{id:'a"b',symbol:'EURUSD',side:'long',market:'forex',openedAt:'2023-02-28T03:40:00.000Z',closedAt:'2023-02-28T04:50:01.070Z',amount:'-12.25000000',currency:'USD'});
 assert.ok(!Object.hasOwn(out,'result'));
});
test('supports selected options for comma decimals and timestamps without embedded offsets',()=>{
 const text='Ticket;Market;Direction;Open;Close;Net amount;Currency\n7;ES;Short;2025-08-05 12:00;2025-08-05 13:00;+0123,00;USD';
 const [out]=mapBrokerCsv(parseBrokerCsv(text,'semicolon'),{...settings,market:'futures',offset:'-04:00',decimal:'comma'});
 assert.equal(out.openedAt,'2025-08-05T16:00:00.000Z');
 assert.equal(out.amount,'123.00');
 assert.equal(out.side,'short');
});
test('rejects other date formats, calendar rollover, mixed offsets, nontrade sides and grouped amounts',()=>{
 const base='8,FX,SELL,2023-02-28 09:10Z,2023-02-28 10:20Z,12.25,EUR';
 for(const row of [
  base.replace('02-28','02-30'),base.replace('09:10Z','09:10'),
  base.replace('SELL','Deposit'),base.replace('12.25','"1,200.25"'),
  base.replace('2023-02-28 09:10Z','28/02/2023 09:10Z'),
 ]){
  assert.throws(()=>mapBrokerCsv(parseBrokerCsv(header+'\n'+row,'comma'),settings),/Row 2:/);
 }
 assert.throws(()=>parseBrokerCsv(header+'\n"mismatched,FX,BUY','comma'),/quoted/);
 assert.throws(()=>mapBrokerCsv(parseBrokerCsv(header+'\n'+base,'comma'),{...settings,mapping:{...settings.mapping,open:4}}),/separate column/);
});

test('identifies the row and which timestamp is blank before previewing an import',()=>{
 const first='1,EURUSD,BUY,2026-01-02T10:00Z,2026-01-02T11:00Z,4,USD';
 for(const [open,close,problem] of [
  ['','2026-01-02T11:00Z',/Row 3: open time is missing/],
  ['2026-01-02T10:00Z','',/Row 3: close time is missing/],
 ]){
  const parsed=parseBrokerCsv(header+'\n'+first+'\n2,EURUSD,BUY,'+open+','+close+',4,USD','comma');
  assert.throws(()=>mapBrokerCsv(parsed,settings),problem);
 }
});
