import test from 'node:test';
import assert from 'node:assert/strict';
import {equitySeries, outcomeCounts, tradeHeatmap, lineGeometry} from '../src/pages/history-charts.js';

test('equity starts at zero, includes losing and flat trades, and measures drawdown from the peak', () => {
  assert.deepEqual(equitySeries([{result:-1},{result:0},{result:2},{result:-1.5}]), {points:[0,-1,-1,1,-.5],drawdown:-1.5});
  assert.deepEqual(equitySeries([]), {points:[0],drawdown:0});
  assert.match(lineGeometry([0,0],10,10).path,/^M0\.00 5\.00 L10\.00 5\.00$/);
  assert.ok(lineGeometry([0,2,-1],100,10).y(2)<lineGeometry([0,2,-1],100,10).y(0));
});

test('mix distinguishes flat results, open trades and closed trades without R', () => {
  const trades=[{closedAt:'x',result:-2},{closedAt:'x',result:1},{closedAt:'x',result:0},{closedAt:'x',result:null},{closedAt:null,result:null}];
  assert.deepEqual(outcomeCounts(trades),{win:1,loss:1,flat:1,unrecorded:1,open:1});
});

test('28-day entry heatmap uses the account time zone and includes days with no entries', () => {
  const trades=[{openedAt:'2026-12-07T23:59:00Z'},{openedAt:'2026-12-08T00:01:00Z'},{openedAt:'2026-10-01T00:00:00Z'},{openedAt:'bad'}];
  assert.deepEqual(tradeHeatmap([], 'Asia/Kolkata'), []);
  assert.equal(tradeHeatmap(trades, 'Asia/Kolkata').length,28);
  assert.equal(tradeHeatmap(trades, 'Asia/Kolkata').at(-1).count,2);
  assert.deepEqual(tradeHeatmap(trades, 'UTC').slice(-3).map(d=>d.count),[0,1,1]);
});
