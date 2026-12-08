import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createMetaTraderApi } from '../src/metatrader.js';
import { parseReport, toTrade, number, serverTime } from '../src/metatrader-parse.js';

const mt5 = `<html><body>Account: 5012345<table>
<tr><th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th><th>Price</th><th>S / L</th><th>T / P</th><th>Time</th><th>Price</th><th>Commission</th><th>Swap</th><th>Profit</th></tr>
<tr><td>2026.11.02 09:15:00</td><td>7001</td><td>EURUSD</td><td>buy</td><td>0.10</td><td>1.1000</td><td>1.0950</td><td>1.1100</td><td>2026.11.02 11:00:00</td><td>1.1100</td><td>-0.70</td><td>0</td><td>100.00</td></tr>
<tr><td>2026.11.03 09:15:00</td><td>7002</td><td>XAUUSD</td><td>sell</td><td>1.00</td><td>2,000.00</td><td>0.00</td><td>0.00</td><td>2026.11.03 12:00:00</td><td>1,990.00</td><td>0</td><td>0</td><td>10</td></tr>
<tr><td>2026.11.04 09:15:00</td><td>7003</td><td>GBPUSD</td><td>sell</td><td>0.10</td><td>1.3000</td><td>1.3050</td><td>0</td><td>2026.11.04 10:00:00</td><td>1.3050</td><td>0</td><td>0</td><td>-50</td></tr>
<tr><td>2026.11.05 00:00:00</td><td>1</td><td>balance</td><td>balance</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td>1000</td></tr>
</table></body></html>`;

test('MT5 HTML report: computes R when known and retains the closed trade with no stop', () => {
  const r = parseReport(mt5);
  assert.equal(r.found, 3); assert.equal(r.trades.length, 3); assert.equal(r.skipped.length, 0);
  assert.equal(r.trades[0].ref, 'mt:5012345:7001'); assert.equal(r.trades[0].result, 2); assert.equal(r.trades[0].side, 'long');
  assert.equal(r.trades[1].side, 'short');
  assert.equal(r.trades[1].stop, null); assert.equal(r.trades[1].result, null);
  assert.equal(r.trades[2].result, -1);
});

test('MT4 CSV layout with semicolons', () => {
  const csv = 'Ticket;Open Time;Type;Size;Item;Price;S / L;T / P;Close Time;Price;Commission;Taxes;Swap;Profit\n9001;2026.11.02 09:00;buy;0.5;BTCUSD;100;90;0;2026.11.02 10:00;120;0;0;0;5';
  const r = parseReport(csv);
  assert.equal(r.trades[0].market, 'crypto'); assert.equal(r.trades[0].result, 2);
});

test('rejects unrelated files, empties and oversize', () => {
  assert.ok(parseReport('hello').error); assert.ok(parseReport('').error);
  assert.ok(parseReport('x'.repeat(1_600_000)).error);
});

test('a stop moved past entry is recorded without guessing R', () => {
  const t = toTrade({ ticket: '1', symbol: 'EURUSD', type: 'buy', openedAt: new Date(0), closedAt: new Date(1), entry: 1, exit: 1.2, stop: 1.1 });
  assert.equal(t.trade.result, null);
  assert.equal(t.trade.stop, 1.1);
});

test('number and time helpers', () => {
  assert.equal(number('1 234.50'), 1234.5); assert.equal(number('1,5'), 1.5); assert.ok(Number.isNaN(number('abc')));
  assert.equal(serverTime('2026.11.02 09:15:00').toISOString(), '2026-11-02T09:15:00.000Z'); assert.equal(serverTime('nope'), null);
});

test('hostile files finish quickly', () => {
  for (const evil of ['Account: ' + ' '.repeat(1_000_000) + 'x', '<tr>' + '<td>'.repeat(200_000), '<tr><td>' + 'a'.repeat(1_400_000) + '</td></tr>']) {
    const t = Date.now(); parseReport(evil); assert.ok(Date.now() - t < 1500, 'parse took too long');
  }
});

test('report times are moved from broker server time to UTC', () => {
  const r = parseReport(mt5, 180);   // broker at UTC+3
  assert.equal(r.trades[0].openedAt.toISOString(), '2026-11-02T06:15:00.000Z');
  assert.equal(r.trades[0].closedAt.toISOString(), '2026-11-02T08:00:00.000Z');
  assert.equal(parseReport(mt5).trades[0].openedAt.toISOString(), '2026-11-02T09:15:00.000Z');
});

async function call(api, body, method = 'POST') {
  let result;
  const request = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
    method, headers: { 'content-type': 'application/json' },
  });
  await api.handler(request, {
    writeHead(status) { result = { status }; },
    end(json) { result.body = JSON.parse(json); },
  });
  return result;
}

test('Report preview includes only committed journal trades without account refs', async () => {
  const tx = {
    async query(sql, params = []) {
      if (sql.includes('trades_result_or_mt_import') || sql.includes("attname='broker_details'")) return { rows: [{ ready: true }] };
      if (sql.includes('INSERT INTO mt_imported')) return { rows: params[1].endsWith(':7001') ? [{ ref: params[1] }] : [] };
      if (sql.includes('INSERT INTO trades')) return { rows: [{ id: '100' }] };
      return { rows: [] };
    },
    release() {},
  };
  const pool = {
    connect: async () => tx,
    query: async sql => ({ rows: sql.includes('count(*)') ? [{ n: 1 }] : [] }),
  };
  const api = createMetaTraderApi(pool, {
    authenticate: async () => ({ uid: 'test-user' }),
    plans: { hasPlan: async () => true, activePlan: async () => ({ plan: 'pro' }) },
  });
  const result = await call(api, { action: 'import', confirmOwnership: true, text: mt5 });
  assert.equal(result.status, 200);
  assert.equal(result.body.imported, 1);
  assert.equal(result.body.duplicates, 2);
  assert.equal(result.body.skippedCount, 0);
  assert.deepEqual(result.body.recentTrades, [{
    symbol: 'EURUSD', side: 'long', closedAt: '2026-11-02T09:00:00.000Z', result: 2, brokerDetails: {profit:100,commission:-0.7,swap:0},
  }]);
});

test('Live preview reads a bounded, user-scoped window of actual imports', async () => {
  const now = new Date('2026-12-05T12:00:00Z');
  let requested;
  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM mt_links')) return { rows: [{ id: 'link' }] };
      if (sql.includes('FROM mt_imported i')) {
        requested = params;
        assert.match(sql, /t.user_id=i.user_id/);
        assert.match(sql, /i.user_id=\$1 AND i.source='live'/);
        return { rows: [{ id: '2', symbol: 'USDJPY', result: '-1' }, { id: '1', symbol: 'EURUSD', result: '2' }] };
      }
      return { rows: [{ n: 2 }] };
    },
  };
  const api = createMetaTraderApi(pool, {
    now: () => now, authenticate: async () => ({ uid: 'test-user' }),
    plans: { activePlan: async () => ({ plan: 'pro' }) },
  });
  const result = await call(api, undefined, 'GET');
  assert.equal(result.status, 200);
  assert.deepEqual(requested, ['test-user', new Date('2026-12-05T11:50:00Z'), 7]);
  assert.deepEqual(result.body.recentLiveTrades.map(t => t.id), ['1', '2']);
});

test('MT5 mixed history sections do not read orders, deals or open positions as closed trades', () => {
  const title = name => '<tr><td colspan="13"><b>' + name + '</b></td></tr>';
  const unrelated = '<tr><td>2026.11.06 09:00:00</td><td>9001</td><td>EURUSD</td><td>buy</td><td>0.10</td><td>1.10</td><td>1.095</td><td></td><td></td><td>1.11</td><td></td><td></td><td></td></tr>';
  const mixed = mt5.replace('</table>', title('Orders') + unrelated + title('Deals') + unrelated
    + title('Open Positions') + unrelated + title('Working Orders') + unrelated + '</table>');
  const report = parseReport(mixed);
  assert.equal(report.found, 3);
  assert.equal(report.trades.length, 3);
  assert.equal(report.skipped.length, 0);
});

test('MT4 closed transactions stop before the open trades block', () => {
  const columns = 'Ticket;Open Time;Type;Size;Item;Price;S / L;T / P;Close Time;Price;Commission;Taxes;Swap;Profit';
  const history = ['Closed Transactions', columns,
    '9001;2026.11.02 09:00;buy;0.5;BTCUSD;100;90;0;2026.11.02 10:00;120;0;0;0;5',
    'Open Trades', '9002;2026.11.02 09:00;buy;0.5;BTCUSD;100;90;0;;120;0;0;0;5'];
  const result = parseReport(history.join('\n'));
  assert.equal(result.found, 1);
  assert.equal(result.trades.length, 1);
  assert.equal(result.skipped.length, 0);
});

test('an order/deal-only report asks for closed-position history rather than calling orders open trades', () => {
  const report = mt5.replace('<table>', '<table><tr><th>Orders</th></tr>');
  assert.match(parseReport(report).error, /closed positions/i);
});

test('an unreadable date in a report is not reported as an open position', () => {
  const report = parseReport(mt5.replace('2026.11.02 11:00:00', 'Not a date'));
  assert.match(report.skipped[0].reason,/unreadable/i);
});

test('MT5 HTML with hidden spacer cells keeps closed positions and real blank stops aligned', () => {
  const html = mt5
    .replaceAll(/<td>(buy|sell)<\/td>/g, '$&<td class="hidden" colspan="8"></td>')
    .replace('<td>0.00</td><td>0.00</td><td>2026.11.03 12:00:00</td>', '<td>&nbsp;</td><td></td><td>2026.11.03 12:00:00</td>');
  assert.deepEqual(parseReport(html), parseReport(mt5));
  const missingClose = parseReport(html.replace('2026.11.03 12:00:00', ''));
  assert.equal(missingClose.trades.length, 2);
  assert.match(missingClose.skipped[0].reason, /no closing time/i);
});

test('MT5 HTML report reads account currency from the header independently of R', () => {
  const report=parseReport(mt5.replace('<table>', '<table><tr><td>Account:</td><td>5012345&nbsp;(USD, Fixture)</td></tr>'));
  assert.equal(report.trades[1].result,null);
  assert.deepEqual(report.trades[1].brokerDetails,{currency:'USD',profit:10,commission:0,swap:0});
  assert.equal(report.trades[0].brokerDetails.commission,-0.70);
});

test('report-only action returns the statement balance and exact rows without touching any journal or plan', async () => {
  const texts = mt5.replace('Account: 5012345', 'Account: 5012345 (USD)')
    .replace('</table>', `<tr><td>Deals</td></tr>
      <tr><td>Balance:</td><td>96 103.48</td><td>Free Margin:</td><td>50 000.50</td></tr>
      <tr><td>Results</td></tr>
      <tr><td>Total Net Profit:</td><td>-3 896.52</td></tr></table>`);
  const never = () => { throw new Error('preview must not use the database or entitlements'); };
  const api = createMetaTraderApi({ query: never, connect: never }, {
    authenticate: async () => ({uid:'preview-user'}),
    plans: { hasPlan: never, activePlan: never },
  });
  const response = await call(api, { action:'preview', text:texts });
  assert.equal(response.status,200);
  assert.deepEqual(response.body.statement,{currency:'USD',balance:96103.48,netProfit:-3896.52});
  assert.equal(response.body.trades.length,3);
  assert.equal(response.body.trades[0].closedAt,'2026-11-02T11:00:00');
  assert.equal(response.body.trades[0].profit,100);
  assert.equal(response.body.trades[0].ref,undefined);
  assert.ok(!JSON.stringify(response.body).includes('5012345'));
  const summary = await call(api,{action:'preview',summaryOnly:true,text:texts});
  assert.equal(summary.status,200);
  assert.deepEqual(summary.body.statement,response.body.statement);
  assert.equal('trades' in summary.body,false);
  assert.equal((await call(api, { action:'preview', text:'Unrecognized' })).status,400);
  const conflicting=texts.replace('<td>Results</td>','<td>Balance:</td><td>10 000.00</td></tr><tr><td>Results</td>');
  assert.equal(parseReport(conflicting,0,{includeStatement:true}).statement.balance,undefined);
});

test('import check returns an opt-in sample of the selected report, bounded and stripped of account metadata', async () => {
  const calls = [];
  const pool = { query: async (sql, args) => {
    calls.push({ sql, args });
    return { rows: sql.includes('count(*)') ? [{ n: 0 }] : [] };
  } };
  const api = createMetaTraderApi(pool, { authenticate: async () => ({ uid:'preview-owner' }) });
  const response = await call(api, { action:'import_check', text:mt5, includeSample:true });
  assert.equal(response.status,200);
  assert.deepEqual(response.body.sampleTrades.map(({symbol,side})=>[symbol,side]),[
    ['EURUSD','long'],['XAUUSD','short'],['GBPUSD','short'],
  ]);
  for(const row of response.body.sampleTrades){
    assert.deepEqual(Object.keys(row).sort(),['closedAt','side','symbol']);
    assert.ok(Number.isFinite(Date.parse(row.closedAt)));
  }
  assert.ok(calls.some(({sql,args})=>sql.includes('FROM mt_imported WHERE user_id=$1')&&args[0]==='preview-owner'));
  const regular=await call(api,{action:'import_check',text:mt5});
  assert.ok(!Object.hasOwn(regular.body,'sampleTrades'));
});

test('legacy connection creation returns the exact new link ID without claiming a check-in', async () => {
  const tx = {
    query:async(sql,args)=>{
      if(sql.includes('INSERT INTO mt_links')) {
        assert.match(sql,/RETURNING id::text AS id/);
        assert.deepEqual(args.slice(0,3),['link-owner','Desktop','mt4']);
        return {rows:[{id:'new-link'}]};
      }
      return {rows:sql.includes('count(*)')?[{n:1}]:[]};
    },
    release(){},
  };
  const pool = { connect:async()=>tx, query:async sql=>({rows:sql.includes('count(*)')?[{n:0}]:[]}) };
  const api=createMetaTraderApi(pool,{authenticate:async()=>({uid:'link-owner'}), plans:{hasPlan:async()=>true,activePlan:async()=>({plan:'pro'})}});
  const response=await call(api,{action:'link',label:'Desktop',platform:'mt4'});
  assert.equal(response.status,200);
  assert.equal(response.body.linkId,'new-link');
  assert.equal(typeof response.body.token,'string');
  assert.ok(!Object.hasOwn(response.body,'lastSeenAt'));
});
