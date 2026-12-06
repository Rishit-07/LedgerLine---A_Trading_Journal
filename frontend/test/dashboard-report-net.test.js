import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardJournalResult, dashboardReportNet } from '../src/pages/dashboard-report-net.js';

test('only the net printed in a selected report is shown as report net P&L',()=>{
  const result=dashboardReportNet({currency:'USD',balance:96103.48,netProfit:-3896.52});
  assert.equal(result.value,'-$3,896.52');
  assert.equal(result.tone,'negative');
  assert.match(result.label,/selected report/);
  assert.match(result.note,/full report period/);
  assert.equal(dashboardReportNet({currency:'USD',balance:96103.48}),null);
  assert.equal(dashboardReportNet({netProfit:60}),null);
  assert.equal(dashboardReportNet({currency:'USD',netProfit:0}).value,'$0.00');
});

test('no upload: journal gross is clearly labeled, then fallback to R, then missing',()=>{
  const data={monthlyClosedCount:21,monthlyScoredCount:5,monthlyBooked:0.41};
  const cash=dashboardJournalResult({...data,monthlyBrokerProfit:[{currency:'USD',profit:-896.7,count:11}]});
  assert.equal(cash.value,'-$896.70');
  assert.doesNotMatch(cash.label,/net/i);
  assert.match(cash.note,/before separate charges.*11 of 21/);
  const scored=dashboardJournalResult(data);
  assert.equal(scored.value,'+0.41R');
  assert.match(scored.label,/R$/);
  assert.equal(dashboardJournalResult({...data,monthlyBooked:null,monthlyScoredCount:0}).value,'—');
});
