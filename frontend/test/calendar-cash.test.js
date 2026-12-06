import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarCash, calendarTradeCash } from '../src/pages/calendar-cash.js';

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
