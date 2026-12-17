import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarTradeCash } from '../src/pages/calendar-cash.js';
import { dashboardPnlDetails } from '../src/pages/dashboard-pnl-details.js';

const recorded = { currency:'USD', profit:100, commission:-5, swap:0, fee:-2 };
const partial = { currency:'USD', profit:80 };
const make = (symbol, closedDay, broker, manual, result = null) => {
  const cash = calendarTradeCash(broker, manual);
  return { symbol, closedDay, cash, result, manual:!broker && !!manual, charges:broker
    ? Object.fromEntries(['commission','swap','fee','tax'].filter(key=>Number.isFinite(broker[key])).map(key=>[key,broker[key]])) : {} };
};
const rows = [
  make('Net', '2026-12-10', recorded),
  make('Gross', '2026-12-09', partial),
  make('Manual', '2026-12-08', null, {amount:-12,currency:'EUR'}),
  make('R only', '2026-12-07', null, null, -2),
  make('Unknown', '2026-12-06', null, null),
];
const data = {
  day:'2026-12-11',streakTimezone:'Asia/Kolkata',monthlyPnlRows:[...rows].reverse(),
  monthlyCash:rows.map(row=>row.cash).filter(Boolean),monthlyClosedCount:5,
  monthlyScoredCount:1,monthlyBooked:-2,
};

test('uses the journal month, groups by currency and basis, and preserves unpriced trades', () => {
  const model = dashboardPnlDetails(data);
  assert.match(model.period,/1 Dec 2026 to 31 Dec 2026 · Asia\/Kolkata/);
  assert.deepEqual(model.totals.map(t=>[t.currency,t.basis,t.value,t.count]),[
    ['EUR','net','-EUR\u00a012.00',1], ['USD','net','$93.00',1], ['USD','before charges','$80.00',1],
  ]);
  assert.match(model.journal.note,/3 of 5 closed trades/);
  assert.deepEqual(model.rows.map(row=>row.symbol),rows.map(row=>row.symbol));
  assert.match(model.rows[0].charges,/Commission:.*Swap:.*Fee:/);
  assert.match(model.rows[1].basis,/charges incomplete/);
  assert.equal(model.rows[2].basis,'Manually recorded net');
  assert.equal(model.rows[3].money,'-2R');
  assert.equal(model.rows[4].money,'Not recorded');
});

test('the saved statement remains separate from journal totals and uses a verified import date only', () => {
  const statement = {currency:'USD',netProfit:-3896.52,importedAt:'2026-12-12T02:30:00.000Z'};
  const model = dashboardPnlDetails({...data,latestStatementNet:statement});
  assert.equal(model.statement.value,'-$3,896.52');
  assert.match(model.statement.note,/full report period/);
  assert.equal(model.statementImport,'12 Dec 2026');
  assert.equal(model.rows.length,5);
  assert.equal(dashboardPnlDetails({...data,latestStatementNet:{...statement,importedAt:42}}).statementImport,'');
});

test('older API responses do not show an empty or misleading drilldown', () => {
  assert.equal(dashboardPnlDetails({}),null);
  const empty=dashboardPnlDetails({day:'2028-02-12',monthlyPnlRows:[],monthlyClosedCount:0});
  assert.match(empty.period,/29 Feb 2028/);
  assert.deepEqual(empty.totals,[]);
  assert.deepEqual(empty.rows,[]);
});
