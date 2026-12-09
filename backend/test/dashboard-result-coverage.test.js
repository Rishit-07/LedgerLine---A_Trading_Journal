import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboardHandler } from '../src/dashboard.js';

test('monthly dashboard counts closed trades with unavailable R without affecting performance', async () => {
  const base = { openedDay: '2026-12-01', openedAt: '2026-12-01T10:00:00Z', checks: 0, kept: 0 };
  const closed = { ...base, closedDay: '2026-12-02', closedAt: '2026-12-02T10:00:00Z' };
  const data = { day: '2026-12-06', maxTrades: 4, trades: [
    { ...closed, result: 4.43, brokerDetails: { profit: 10, currency: 'USD' } },
    { ...closed, result: null, brokerDetails: { profit: -20, currency: 'EUR' } },
    { ...base, closedAt: null, closedDay: null, result: null },
    { ...closed, openedDay: '2026-11-01', openedAt: '2026-11-01T10:00:00Z',
      closedAt: '2026-11-02T10:00:00Z', closedDay: '2026-11-02', result: null },
  ] };
  const handler = createDashboardHandler({ query: async () => ({ rows: [data] }) }, async () => ({ uid: 'fixture-user' }));
  let body;
  await handler({}, {
    writeHead(status) { assert.equal(status, 200); },
    end(value) { body = JSON.parse(value); },
  });
  assert.equal(body.monthlyClosedCount, 2);
  assert.equal(body.monthlyScoredCount, 1);
  assert.equal(body.monthlyBooked, 4.43);
  assert.deepEqual(body.monthlyBrokerProfit, [{ currency:'EUR', profit:-20, count:1 }, { currency:'USD', profit:10, count:1 }]);
  assert.equal(body.recentTrades.some(t=>Object.hasOwn(t,'brokerDetails')),false);
  assert.equal(body.winRate, 100);
  assert.equal(body.open.length, 1);
});

test('dashboard uses the displayed risk metric for an approaching-limit notification', async () => {
  const day = '2026-12-09';
  const notices=[];
  const trade={openedDay:day,closedDay:day,openedAt:day+'T09:00:00Z',closedAt:day+'T11:00:00Z',checks:0,kept:0,result:-1.49};
  const data={day,dailyLossLimit:2,maxTrades:4,trades:[trade]};
  const handler=createDashboardHandler({query:async()=>({rows:[data]})},async()=>({uid:'fixture-loss-user'}),{
    notifyLossLimit:async (...args)=>notices.push(args),
  });
  const response={writeHead(status){assert.equal(status,200);},end(){}};
  await handler({},response);
  assert.deepEqual(notices,[]);
  trade.result=-1.5;
  await handler({},response);
  assert.deepEqual(notices,[['fixture-loss-user',day]]);
  trade.result=null;
  await handler({},response);
  assert.equal(notices.length,1);
});
