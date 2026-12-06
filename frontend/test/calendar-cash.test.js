import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarCash, calendarMonthlyPerformance, calendarTradeCash } from '../src/pages/calendar-cash.js';

test('Calendar cash uses broker numbers, including signed charges, not R', () => {
  const a=calendarTradeCash({currency:'USD',profit:-1285,commission:-6.97,swap:0});
  assert.equal(calendarCash([a],1).text,'-$1,291.97');
  assert.equal(calendarCash([a],1).state,-1);
  assert.equal(calendarTradeCash({currency:'USD',result:-2.63}),null);
  assert.equal(calendarCash([],2).text,'—');
});

test('independent currencies and incomplete broker amounts are not turned into an invented net', () => {
  const usd=calendarTradeCash({currency:'USD',profit:100,commission:-5});
  const eur=calendarTradeCash({currency:'EUR',profit:10,commission:-1,swap:0});
  const mixed=calendarCash([usd,eur],3);
  assert.equal(mixed.text,'EUR 9.00 · $100.00');
  assert.equal(mixed.state,null);
  assert.equal(mixed.partial,true);
  assert.match(mixed.note,/before charges.*2 of 3.*separately/);
});

test('manual net cash combines with complete broker cash but stays separate from before-charge amounts', () => {
  const manual=calendarTradeCash(null,{currency:'USD',amount:-10});
  const broker=calendarTradeCash({currency:'USD',profit:40,commission:-2,swap:0});
  const incomplete=calendarTradeCash({currency:'USD',profit:12});
  assert.equal(calendarCash([manual,broker],2).text,'$28.00');
  const differentBasis=calendarCash([manual,broker,incomplete],3);
  assert.match(differentBasis.text,/\$28\.00 net/);
  assert.match(differentBasis.text,/\$12\.00 before charges/);
  assert.match(differentBasis.note,/not added together/);
  assert.equal(differentBasis.state,null);
});

test('the shared monthly calendar tiles use net P&L and distinguish unknown outcomes from zero', () => {
  const tiles = summary => Object.fromEntries(calendarMonthlyPerformance(summary).map(([name,value]) => [name,value]));
  const november = tiles({tradeCount:4,tradingDays:2,mostTraded:'EURUSD',
    days:[{cash:[{currency:'USD',count:3,gross:105,net:94.25,complete:true}]}],
    cashPerformance:{scored:3,wins:2,losses:0,flat:1,winRate:200/3,
      amounts:[{currency:'USD',averageWin:47.125,averageLoss:null,largestWin:64.25,largestLoss:null}]}});
  assert.equal(november['Monthly P&L'],'$94.25');
  assert.equal(november['Closed trades'],4);
  assert.equal(november['Winning trades'],2);
  assert.equal(november['Losing trades'],0);
  assert.equal(november['Win rate (net cash)'],'66.67%');
  assert.equal(november['Cash coverage'],'3 of 4');
  assert.equal(november['Average win'],'$47.13');
  assert.equal(november['Largest win'],'$64.25');
  assert.equal(november['Largest loss'],'—');
  const december = tiles({tradeCount:0,days:[],cashPerformance:{scored:0,wins:0,losses:0,winRate:null,amounts:[]}});
  assert.equal(december['Closed trades'],0);
  assert.equal(december['Monthly P&L'],'—');
  assert.equal(december['Win rate (net cash)'],'—');
});
