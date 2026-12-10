import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverLocations, discoverResults } from '../src/features/events/discover-filters.js';

const now = Date.parse('2026-12-10T18:00Z');
const rows = [
  {slug:'a',title:'Cafe trading',city:'São Paulo',country:'BR',host:'Rita Santos',venue:'Sala 1',format:'in_person',startsAt:'2026-12-11T08:00Z'},
  {slug:'b',title:'Trading Q&A',city:'Bengaluru',country:'IN',format:'in_person',startsAt:'2026-12-18T08:00Z',myStatus:'going'},
  {slug:'c',title:'Market Q&A',format:'online',startsAt:'2026-12-13T09:00Z',myRole:'host'},
];
const ids = (filter) => discoverResults(rows,filter,now).map(e=>e.slug);
test('events search uses accent-insensitive words across title, location, host and visible venue',()=>{
  assert.deepEqual(ids({query:'rita sao CAFE'}),['a']);
  assert.deepEqual(ids({query:'sala 1'}),['a']);
  assert.deepEqual(ids({query:'online market'}),['c']);
  assert.deepEqual(ids({query:'Bengaluru Rita'}),[]);
});
test('city, format, date and attendance filters compose and never offer online as a city',()=>{
  assert.deepEqual(discoverLocations(rows),[['Bengaluru|IN','Bengaluru, IN'],['São Paulo|BR','São Paulo, BR']]);
  assert.deepEqual(ids({format:'in_person',location:'Bengaluru|IN',going:true}),['b']);
  assert.deepEqual(ids({format:'in_person',location:'Bengaluru|IN',going:true,week:true}),[]);
  assert.deepEqual(ids({going:true,week:true}),['c']);
});

test('calendar supports single days and inclusive date ranges in the viewer’s time zone',()=>{
  assert.deepEqual(ids({from:'2026-12-11'}),['a']);
  assert.deepEqual(ids({from:'2026-12-11',through:'2026-12-13'}),['a','c']);
  assert.deepEqual(ids({through:'2026-12-13',query:'market'}),['c']);
  assert.deepEqual(ids({from:'2026-12-14',through:'2026-12-17'}),[]);
});
