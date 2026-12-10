import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverLocations, discoverResults, groupDiscoverPins, myEventCityRoutes } from '../src/features/events/discover-filters.js';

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

test('globe groups overlapping city pins into one chronological timeline without online events',()=>{
  const pin={lat:12.9,lon:77.6};
  const groups=groupDiscoverPins([
    {...rows[1],pin},{...rows[0],slug:'first-city',city:'Bengaluru',country:'IN',pin}, {...rows[2],pin},
    {...rows[0],slug:'other-city',pin:{lat:-23.55,lon:-46.63}}
  ]);
  assert.equal(groups.size,2);
  assert.deepEqual(groups.get('Bengaluru|IN').events.map(e=>e.slug),['first-city','b']);
  assert.equal(groups.get('Bengaluru|IN').title,'2 events in Bengaluru');
  assert.equal(groups.get('São Paulo|BR').events.length,1);
});

test('pin highlights and connections reflect only the viewer’s own hosted or confirmed city events', () => {
  const blr = { ...rows[1], pin: { lat: 12.9, lon: 77.6 } };
  const sao = { ...rows[0], myRole: 'host', pin: { lat: -23.5, lon: -46.6 } };
  const pending = { ...blr, city: 'Mumbai', pin: { lat: 19.07, lon: 72.88 }, myStatus: 'pending' };
  const groups = groupDiscoverPins([blr, sao, pending]);
  assert.equal(groups.get('Bengaluru|IN').mine, true);
  assert.equal(groups.get('São Paulo|BR').mine, true);
  assert.equal(groups.get('Mumbai|IN').mine, false);
  assert.deepEqual(myEventCityRoutes(groups.values(), 'Mumbai|IN'), [[[77.6, 12.9], [-46.6, -23.5]]]);
  assert.deepEqual(myEventCityRoutes(groups.values(), 'São Paulo|BR'), [[[-46.6, -23.5], [77.6, 12.9]]]);
  assert.deepEqual(myEventCityRoutes(groupDiscoverPins([blr, pending]).values()), []);
});
