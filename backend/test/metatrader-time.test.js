import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReport, toTrade, brokerOffset } from '../src/metatrader-parse.js';

const head = '<tr><th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th><th>Price</th><th>S / L</th><th>T / P</th><th>Time</th><th>Price</th><th>Commission</th><th>Swap</th><th>Profit</th></tr>';
const row = (pos, open, close) => `<tr><td>${open}</td><td>${pos}</td><td>EURUSD</td><td>buy</td><td>0.10</td><td>1.1000</td><td>1.0950</td><td>1.1100</td><td>${close}</td><td>1.1100</td><td>0</td><td>0</td><td>100</td></tr>`;
const report = (...rows) => `<html><body>Account: 5012345<table>${head}${rows.join('')}</table></body></html>`;

test('the usual broker clock is UTC+2 in winter and UTC+3 in summer, switching with US daylight saving', () => {
  assert.equal(brokerOffset(new Date('2026-01-15T10:00:00Z')), 120);
  assert.equal(brokerOffset(new Date('2026-07-15T10:00:00Z')), 180);
  assert.equal(brokerOffset(new Date('2026-03-05T10:00:00Z')), 120);     // US clocks change on 8 March, not the EU date
  assert.equal(brokerOffset(new Date('2026-03-10T10:00:00Z')), 180);
});

test('a report and live sync give the same UTC time for the same trade, with no choice asked', () => {
  const [imported] = parseReport(report(row(7001, '2026.11.03 11:00:00', '2026.11.03 13:00:00')), 'auto').trades;
  const { trade: live } = toTrade({ account: '5012345', ticket: '7001', type: 'buy', symbol: 'EURUSD', volume: 0.1,
    openedAt: new Date('2026-11-03T09:00:00Z'), closedAt: new Date('2026-11-03T11:00:00Z'), entry: 1.1, exit: 1.11, stop: 1.095, target: 1.12 });
  assert.equal(imported.openedAt.getTime() - live.openedAt.getTime(), 0);
  assert.equal(imported.closedAt.getTime() - live.closedAt.getTime(), 0);
});

test('summer reports are read at UTC+3', () => {
  const [t] = parseReport(report(row(1, '2026.07.07 12:00:00', '2026.07.07 13:00:00')), 'auto').trades;
  assert.equal(t.openedAt.toISOString(), '2026-07-07T09:00:00.000Z');
});

test('a trade at 23:30 server time lands on the right local day for a user in Asia/Kolkata', () => {
  const [t] = parseReport(report(row(1, '2026.11.03 22:00:00', '2026.11.03 23:30:00')), 'auto').trades;
  assert.equal(t.closedAt.toISOString(), '2026-11-03T21:30:00.000Z');
  assert.equal(t.closedAt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }), '2026-11-04');
});

test('a server on plain UTC is recognised from the weekend gap, and an ambiguous file keeps the usual broker clock', () => {
  // Sunday 21:30 on a UTC server is the market opening. Read as UTC+2 it would be Sunday 19:30 UTC, when the market is shut.
  const utc = parseReport(report(row(1, '2026.11.01 21:30:00', '2026.11.01 22:30:00')), 'auto');
  assert.equal(utc.timeModel, 'utc'); assert.equal(utc.trades[0].openedAt.toISOString(), '2026-11-01T21:30:00.000Z');
  const midweek = parseReport(report(row(2, '2026.11.03 11:00:00', '2026.11.03 12:00:00')), 'auto');
  assert.equal(midweek.timeModel, 'broker');
  const usual = parseReport(report(row(3, '2026.11.02 00:30:00', '2026.11.02 02:00:00')), 'auto');   // Monday 00:30 server = Sunday 22:30 UTC, open
  assert.equal(usual.timeModel, 'broker');
});

test('an explicit fixed offset still works for callers that send one', () => {
  const [t] = parseReport(report(row(1, '2026.11.03 11:00:00', '2026.11.03 13:00:00')), 180).trades;
  assert.equal(t.openedAt.toISOString(), '2026-11-03T08:00:00.000Z');
});
