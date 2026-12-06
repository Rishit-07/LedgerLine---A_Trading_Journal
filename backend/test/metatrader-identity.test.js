import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReport, toTrade } from '../src/metatrader-parse.js';

const columns = 'Account Login;Order;Deal;Position ID;Open Time;Close Time;Type;Volume;Symbol;Open Price;Close Price;Profit';
const line = (account, position) => [account, 9001, 8001, position, '2026.11.30 09:00:00', '2026.11.30 09:30:00', 'buy', 0.5, 'XAUUSD', 2000, 2001, 5].join(';');

test('a closed report uses the same account and position key as live sync, independent of the timestamp offset', () => {
  const [imported] = parseReport([columns, line('5012345', '7001')].join('\n')).trades;
  const { trade: live } = toTrade({ account: '5012345', ticket: '7001', type: 'buy', symbol: 'XAUUSD', volume: 0.5,
    openedAt: new Date('2026-11-30T07:00:00Z'), closedAt: new Date('2026-11-30T07:30:00Z'), entry: 2000, exit: 2001 });
  assert.notDeepEqual(imported.closedAt, live.closedAt);
  assert.equal(imported.ref, live.ref);
  assert.equal(imported.legacyReportRef, undefined);
});

test('same position on separately identified accounts and different positions on the same account stay distinct', () => {
  const result = parseReport([columns, line('5012345', '7001'), line('5012346', '7001'), line('5012345', '7002')].join('\n'));
  assert.deepEqual(result.trades.map(t => t.ref), ['mt:5012345:7001', 'mt:5012346:7001', 'mt:5012345:7002']);
});

test('the importer does not invent an account or legacy link for an anonymous row', () => {
  const [trade] = parseReport([columns, line('', '7001')].join('\n')).trades;
  assert.equal(trade.ref, 'mt:x:7001');
  assert.equal(trade.legacyReportRef, undefined);
});

test('a named report can identify a legacy order key without reassigning a different account', () => {
  const result = parseReport(['Account: 5012345', columns, line('5012345', '7001'), line('5012346', '7001')].join('\n'));
  assert.equal(result.trades[0].legacyReportRef, 'mt:5012345:9001');
  assert.equal(result.trades[1].legacyReportRef, undefined);
});

test('a newly readable account header does not adopt an anonymous order as a position', () => {
  const [trade] = parseReport(['Account:;5012345', columns, line('5012345', '7001')].join('\n')).trades;
  assert.equal(trade.ref, 'mt:5012345:7001');
  assert.equal(trade.legacyReportRef, undefined);
});

test('import persistence adds only one journal trade in either arrival order', async () => {
  const { createMetaTraderApi } = await import('../src/metatrader.js');
  const [report] = parseReport([columns, line('5012345', '7001')].join('\n')).trades;
  const { trade: live } = toTrade({ account: '5012345', ticket: '7001', type: 'buy', symbol: 'XAUUSD', volume: 0.5,
    openedAt: new Date('2026-11-30T07:00:00Z'), closedAt: new Date('2026-11-30T07:30:00Z'), entry: 2000, exit: 2001 });
  for (const order of [['live', 'report'], ['report', 'live']]) {
    const claims = new Set();
    const journal = [];
    const api = createMetaTraderApi({ connect: async () => ({
      async query(sql, args) {
        if (sql.includes('pg_constraint') || sql.includes('pg_attribute')) return { rows: [{ ready: true }] };
        if (sql.startsWith('INSERT INTO mt_imported')) {
          const key = JSON.stringify(args.slice(0, 2));
          if (claims.has(key)) return { rows: [] };
          claims.add(key);
          return { rows: [{ ref: args[1] }] };
        }
        if (sql.includes('FROM trades x WHERE')) return { rows: [] };
        if (sql.includes('INSERT INTO trades')) journal.push(args);
        return { rows: [{ id: String(journal.length) }], rowCount: 0 };
      },
      release() {},
    }) }, {});
    const inputs = { live, report };
    const first = await api.store('owner', [inputs[order[0]]], order[0], Infinity);
    const second = await api.store('owner', [inputs[order[1]]], order[1], Infinity);
    assert.equal(first.imported, 1);
    assert.equal(second.duplicates, 1);
    assert.equal(journal.length, 1);
  }
});
