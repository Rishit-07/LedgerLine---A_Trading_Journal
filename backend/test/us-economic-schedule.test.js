import test from 'node:test';
import assert from 'node:assert/strict';
import { createCalendarHandlers } from '../src/calendar.js';
import { easternReleaseTime, mergeEconomicSchedules, nyFedCalendarUrl, parseNyFedCalendar } from '../src/us-economic-schedule.js';

const calendar = (month, rows) => `<table><tr><td class="ts-data-table-head"><div>${month}</div></td></tr>
  ${rows.map(([day,title,clock])=>`<tr><td><div>${day}<br/><br/><span class="ts-accordion-content"><a href="https://example.test/" target="_NEW">${title}</a><br/>(${clock})<br/><br/></span></div></td></tr>`).join('')}</table>`;
const december = calendar('December 2026',[
  ['02','ADP National Employment Report','08:15'],
  ['03','ISM Non-Manufacturing','10:00'],
  ['04','Employment Situation','08:30'],
]);

test('reads the dated New York Fed releases and converts ET with daylight saving', () => {
  assert.equal(nyFedCalendarUrl('2026-12'),'https://www.newyorkfed.org/research/calendars/i-dec26.html');
  assert.throws(()=>parseNyFedCalendar(december,'2026-11'),/month/);
  assert.throws(()=>parseNyFedCalendar(calendar('December 2026',[]),'2026-12'),/No dated releases/);
  const rows=parseNyFedCalendar(december,'2026-12');
  assert.deepEqual(rows.map(e=>[e.title,e.at,e.currency,e.impact]),[
    ['ADP National Employment Report','2026-12-02T13:15:00.000Z','USD',3],
    ['ISM Services PMI','2026-12-03T15:00:00.000Z','USD',3],
    ['Employment Situation (Nonfarm Payrolls)','2026-12-04T13:30:00.000Z','USD',3],
  ]);
  assert.equal(easternReleaseTime('2026-07-16','08:30'),'2026-07-16T12:30:00.000Z');
  assert.equal(easternReleaseTime('2026-12-16','20:30'),'2026-12-17T01:30:00.000Z');
});

test('supplements the primary feed, corrects delayed headlines and does not import mismatched numbers', () => {
  const official=parseNyFedCalendar(december,'2026-12');
  const primary=[
    {title:'ADP Employment Change',at:'2026-12-02T13:15:00.000Z',country:'United States',actual:'76K',forecast:'80K',impact:2,source:'Primary'},
    {title:'ISM Services PMI',at:'2026-12-02T15:00:00.000Z',country:'United States',actual:'55',impact:3},
    {title:'ISM Services Prices',at:'2026-12-03T15:00:00.000Z',country:'United States',impact:2},
    {title:'ADP Weekly Employment Change',at:'2026-12-01T13:15:00.000Z',country:'United States',impact:1},
    {title:'Inflation Rate',at:'2026-12-04T13:30:00.000Z',country:'India',impact:3},
  ];
  const rows=mergeEconomicSchedules(primary,[],official);
  const adp=rows.find(e=>e.title==='ADP National Employment Report');
  assert.equal(adp.actual,'76K');assert.equal(adp.impact,3);assert.equal(adp.resultsSource,'Primary');
  const ism=rows.filter(e=>e.title==='ISM Services PMI');
  assert.equal(ism.length,1);assert.equal(ism[0].at,'2026-12-03T15:00:00.000Z');assert.equal(ism[0].actual,undefined);
  assert.ok(rows.includes(primary[2]));assert.ok(rows.includes(primary[3]));assert.ok(rows.includes(primary[4]));
  assert.equal(mergeEconomicSchedules(primary,[],[]).length,primary.length);
});

test('calendar shows the USD release with no commercial calendar data and reports partial coverage',async t=>{
  const old=process.env.TRADING_ECONOMICS_KEY;
  delete process.env.TRADING_ECONOMICS_KEY;
  t.after(()=>{if(old!==undefined)process.env.TRADING_ECONOMICS_KEY=old;});
  t.mock.method(globalThis,'fetch',async url=>{
    if(url.includes('i-dec26.html'))return new Response(december);
    if(url.includes('i-nov26.html'))return new Response(calendar('November 2026',[['05','Initial Claims','08:30']]));
    // The preceding October day is still in the calendar's 34-day back window.
    return new Response('',{status:503});
  });
  const { calendar: handler }=createCalendarHandlers({query:async()=>({rows:[]})},async()=>({uid:'test'}),
    {now:()=>new Date('2026-12-03T03:00:00.000Z')});
  let status,body;
  await handler({url:'/api/calendar'},{writeHead(code){status=code;},end(text){body=JSON.parse(text);}});
  assert.equal(status,200);
  assert.equal(body.sources.economic.status,'not-configured');
  assert.equal(body.sources.usa.status,'partial');
  assert.ok(body.events.some(e=>e.currency==='USD'&&e.at==='2026-12-02T13:15:00.000Z'));
});
