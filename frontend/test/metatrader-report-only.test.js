import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeReportRows } from '../src/features/metatrader/report-only.js';

test('report-only view counts by the file close date, without shifting or combining currencies', () => {
  const rows=[
    { closedAt:'2026-11-30T23:46:00', currency:'USD',profit:-101.25 },
    { closedAt:'2026-11-30T03:25:00', currency:'USD',profit:38.14 },
    { closedAt:'2026-11-30T07:15:00', currency:null,profit:40 },
    { closedAt:'2026-12-01T03:25:00', currency:'EUR',profit:500 },
    { closedAt:'2026-12-01T05:30:00', currency:'USD',profit:null },
  ];
  const day=summarizeReportRows(rows,'2026-11-30');
  assert.equal(day.byDay.get('2026-11-30'),3);
  assert.equal(day.selectedCount,3);
  assert.deepEqual(day.totals,[{currency:'USD',profit:-63.11,count:2}]);
  assert.equal(day.unknownCurrency,1);
  assert.equal(summarizeReportRows(rows).totals.length,2);
});
