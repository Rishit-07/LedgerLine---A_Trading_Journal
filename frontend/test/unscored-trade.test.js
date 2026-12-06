import test from 'node:test';
import assert from 'node:assert/strict';
import { tradeResultLabel, closedSummary } from '../src/pages/workspace-ui.js';

test('closed trades without R remain closed and are excluded from R summaries', () => {
  const unknown = { result:null, closedAt:'2026-12-05T05:10:00Z' };
  const open = { result:null, closedAt:null };
  const breakeven = { result:0, closedAt:'2026-12-05T05:11:00Z' };
  assert.equal(tradeResultLabel(unknown),'R unavailable');
  assert.equal(tradeResultLabel(open),'Open');
  assert.equal(tradeResultLabel(breakeven),'0R');
  assert.deepEqual(closedSummary([unknown, open, breakeven]),{closed:[breakeven],sum:0,winRate:0,average:0});
});
