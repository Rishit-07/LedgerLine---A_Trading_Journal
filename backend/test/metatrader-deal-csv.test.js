import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import pg from 'pg';
import { parseReport } from '../src/metatrader-parse.js';
import { createMetaTraderApi } from '../src/metatrader.js';
import { createStreakApi } from '../src/streak-api.js';
import { createWorkspaceApi } from '../src/workspace.js';
import { createCalendarHandlers } from '../src/calendar.js';
import { calendarCash, calendarTradeCash } from '../../src/config/trade-cash.js';

const head = 'Comment;Commission;Order ID;Account;S/L;Exit unused;Direction;Deal ID;Time;Type;Position ID;Volume;Symbol;Price;Gross Profit;Swap;Fee;T/P;Currency';
const rows = [
  '"last; close";-2;104;570789;0;;out;804;2026.12.01 01:10:00;sell;777;0.50;EURUSD;102;80;-3;-1;0;USD',
  '"scale ""in""";-1;102;570789;97;;in;802;2026.11.30 22:00:00;buy;777;0.25;EURUSD;104;0;0;0;110;USD',
  '"first\nfilled";-2;101;570789;97;;in;801;2026.11.30 21:00:00;buy;777;0.75;EURUSD;100;0;0;0;110;USD',
  'partial;-1;103;570789;97;;out;803;2026.11.30 23:00:00;sell;777;0.50;EURUSD;103;40;0;-0.5;110;USD',
  'funding;;;570789;;;;810;2026.11.30 23:00:00;balance;;;USD;;10000;;;;USD',
  'open;0;105;570789;0;;in;805;2026.11.30 21:30:00;sell;778;0.10;GBPUSD;130;0;0;0;0;USD',
  'short open;0;112;570789;0;;in;812;2026.11.29 11:30:00;sell;780;0.10;XAUUSD;130;0;0;0;0;USD',
  'short close;0;113;570789;0;;out by;813;2026.11.29 15:30:00;buy;780;0.10;XAUUSD;131;-9;0;-1;0;USD',
  'zero open;0;114;570789;0;;in;814;2026.11.28 09:00:00;buy;781;0.10;GBPUSD;130;0;0;0;0;USD',
  'zero close;-0.3;115;570789;0;;out;815;2026.11.28 11:30:00;sell;781;0.10;GBPUSD;131;0.3;0;0;0;USD',
];
const csv = [head,...rows,rows[0]].join('\r\n');
const parsed = text => parseReport(text,120);
test('MT5 deal CSV matches reordered columns, partial fills, signed charges, close by and quoted comments', () => {
  const out=parsed(csv);
  assert.equal(out.who.account,'570789');
  assert.equal(out.found,4);
  assert.equal(out.trades.length,3);
  assert.equal(out.skipped.length,1);
  const [t,short,flat]=out.trades;
  assert.equal(t.ref,'mt:570789:777');
  assert.deepEqual([t.qty,t.entry,t.exit,t.stop,t.target,t.side],[1,101,102.5,97,110,'long']);
  assert.equal(t.openedAt.toISOString(),'2026-11-30T19:00:00.000Z');
  assert.equal(t.closedAt.toISOString(),'2026-11-30T23:10:00.000Z');
  assert.deepEqual([t.brokerDetails.profit,t.brokerDetails.commission,t.brokerDetails.swap,t.brokerDetails.fee,t.brokerDetails.netProfit],
    [120,-6,-3,-1.5,109.5]);
  assert.deepEqual(t.brokerDetails.mt5Deals.map(d=>d.dealId),['801','802','803','804']);
  assert.equal(t.brokerDetails.mt5Deals[0].comment,'first\nfilled');
  assert.equal(t.brokerDetails.mt5Deals[1].comment,'scale "in"');
  assert.deepEqual([short.side,short.brokerDetails.netProfit,flat.brokerDetails.netProfit],['short',-10,0]);
});
test('automatic MT5 deal CSV time applies the broker clock per date and honors embedded offsets', () => {
  const close = text => parseReport(text,'auto').trades.find(t => t.ref === 'mt:570789:777').closedAt.toISOString();
  assert.equal(close(csv),'2026-11-30T23:10:00.000Z');
  const summer = csv.replaceAll('2026.11.', '2026.07.').replaceAll('2026.12.01','2026.07.31');
  assert.equal(close(summer),'2026-07-30T22:10:00.000Z');
  const stamped = zone => csv.replaceAll(/(\d{2}:\d{2}:\d{2})(?=;)/g, '$1'+zone);
  assert.equal(close(stamped('Z')),'2026-12-01T01:10:00.000Z');
  assert.equal(close(stamped('+03:00')),'2026-11-30T22:10:00.000Z');
  assert.match(parseReport(csv.replace('01:10:00;sell','01:10:00Z;sell'),'auto').error,/mixes timestamps/);
});
test('reject incomplete identity, conflicting deal IDs, invalid dates and oversold or reversing positions', () => {
  assert.match(parsed(csv.replace('Position ID','No Position')).error,/Position ID/);
  assert.match(parsed(csv.replace('570789;97;;in;801',';97;;in;801')).error,/account number/);
  assert.match(parsed(csv.replace('570789;97;;in;801','570790;97;;in;801')).error,/more than one/);
  assert.match(parsed(csv.replace('0.75;EURUSD;100','0.75;EURUSD;101').replace('last; close','new')).skipped[0].reason,/conflict/i);
  assert.match(parsed(csv.replace('2026.11.30 21:00:00','2026.02.31 21:00:00')).skipped[0].reason,/unreadable/i);
  assert.match(parsed(csv.replaceAll(';0.75;EURUSD;100',';0.25;EURUSD;100')).skipped[0].reason,/reconciled/i);
  assert.match(parsed(csv.replaceAll(';;out;804',';;inout;804')).skipped[0].reason,/reversal/i);
  const missing = parsed(csv.replaceAll('partial;-1;103','partial;;103')).trades[0];
  assert.equal(missing.brokerDetails.netProfit,undefined);
  assert.equal(calendarTradeCash(missing.brokerDetails).complete,false);
  const embedded = csv.replaceAll(/(\d{2}:\d{2}:\d{2})(?=;)/g,'$1+02:00');
  assert.equal(parseReport(embedded,720).trades[0].closedAt.toISOString(),'2026-11-30T23:10:00.000Z');
  assert.match(parsed(csv.replace('01:10:00;sell','01:10:00+02:00;sell')).error,/mixes timestamps/);
});
test('named positions CSV captures reported net, IDs and notes without assuming a missing gross',()=>{
  const r=parseReport('Net P&L,Account,Currency,Position ID,Ticket ID,Deal ID,Order ID,Side,Symbol,Lots,Close Time,Entry Price,Exit Price,Open Time,Comment\n-50.1,570789,USD,777,555,804,104,Sell,EURUSD,1,2026.12.01 01:10:00,102,103,2026.11.30 12:00:00,"demo, test"');
  const t=r.trades[0];
  assert.deepEqual(t.brokerDetails,{currency:'USD',mt5PositionId:'777',dealId:'804',orderId:'104',ticketId:'555',comment:'demo, test',netProfit:-50.1});
  assert.equal(calendarTradeCash(t.brokerDetails).net,-50.1);
});

const databaseUrl=process.env.STREAK_TEST_DATABASE_URL;
test('MT5 CSV through HTTP persists and deduplicates positions, and flows into History, Calendar and monthly metrics',
  {skip:!databaseUrl},async t=>{
  const pool = new pg.Pool({connectionString:databaseUrl});
  const uid = 'csv-test-'+randomUUID(), stranger = 'csv-test-'+randomUUID();
  const now = ()=>new Date('2026-12-06T12:00:00Z');
  const auth=async req=>({uid:req.headers['x-fixture-user'] || uid});
  const plans={hasPlan:async()=>true,activePlan:async()=>({plan:'pro'})};
  const mt=createMetaTraderApi(pool,{authenticate:auth,now,plans});
  const workspace=createWorkspaceApi(pool,auth).workspace;
  const journalApi=createStreakApi(pool,auth,{});
  const calendar=createCalendarHandlers(pool,auth,{now});
  const server=createServer((req,res)=>{
    const path=req.url.split('?')[0];
    const route={'/api/metatrader':mt.handler,'/api/metatrader/ingest':mt.ingest,'/api/calendar/month':calendar.month,'/api/calendar/day':calendar.day,'/api/workspace':workspace,'/api/streak/journal':journalApi.journal}[path];
    if(route) void route(req,res);
    else res.writeHead(404).end();
  });
  t.after(async()=>{server.close();await pool.query('DELETE FROM ledgerline_accounts WHERE firebase_uid=ANY($1)',[[uid,stranger]]);await pool.end();});
  await pool.query('INSERT INTO ledgerline_accounts(firebase_uid) VALUES($1),($2)',[uid,stranger]);
  await pool.query(`INSERT INTO user_profile(user_id,display_name,markets,timezone,onboarded_at,streak_exchanges)
    VALUES($1,'Fixture',ARRAY['forex'],'UTC',now(),'{}'),($2,'Other',ARRAY['forex'],'UTC',now(),'{}')`,[uid,stranger]);
  await pool.query(`INSERT INTO trades(user_id,market,symbol,side,opened_at,closed_at,manual_cash)
    VALUES($1,'forex','USDJPY','short','2026-11-30 18:00Z','2026-11-30 19:00Z','{"amount":-20.25,"currency":"USD"}')`,[uid]);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const call=async(path,body,user=uid,headers={})=>{
    const res=await fetch('http://127.0.0.1:'+server.address().port+path,{headers:{'content-type':'application/json','x-fixture-user':user,...headers},
      ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    const out=await res.json();
    return {status:res.status,out};
  };
  const mtPath='/api/metatrader';
  const review=await call(mtPath,{action:'import_check',text:csv});
  assert.equal(review.status,200,JSON.stringify(review));
  assert.equal(review.out.newTrades,3);
  assert.equal(review.out.lastTradeAt,'2026-11-30T23:10:00.000Z');
  assert.equal(review.out.account.login,'570789');
  const preview=await call(mtPath,{action:'preview',text:csv,offsetMinutes:120,summaryOnly:true});
  assert.equal(preview.out.lastTradeAt,'2026-11-30T23:10:00.000Z');
  const upload={action:'import',confirmOwnership:true,text:csv,filename:'MT5.csv'};
  const simultaneous=await Promise.all([call(mtPath,upload),call(mtPath,upload)]);
  assert.deepEqual(simultaneous.map(x=>x.status),[200,200],JSON.stringify(simultaneous));
  assert.deepEqual(simultaneous.map(x=>x.out.imported).sort(),[0,3]);
  assert.deepEqual(simultaneous.map(x=>x.out.duplicates).sort(),[0,3]);
  const link=await call(mtPath,{action:'link',label:'Test demo terminal',platform:'mt5'});
  assert.equal(link.status,200);
  const live=await call(mtPath+'/ingest',{account:'570789',currency:'USD',offset_seconds:0,
    trades:[{ticket:'777',symbol:'EURUSD',type:'buy',volume:1,open_price:101,close_price:102.5,
      open_time:Date.parse('2026-11-30T19:00Z')/1000,close_time:Date.parse('2026-11-30T23:10Z')/1000,
      sl:97,tp:110,commission:-6,profit:120,swap:-3,fee:-1.5}]},uid,{authorization:'Bearer '+link.out.token});
  // A broker account stays in one import mode, even when the incoming trade is a duplicate.
  assert.equal(live.status,409,JSON.stringify(live));
  assert.equal(live.out.reason,'report_imported');
  const conflicting=await call(mtPath,{...upload,text:csv.replaceAll(';777;',';779;')});
  assert.equal(conflicting.status,409);
  const day=await call('/api/calendar/day?date=2026-11-30');
  assert.equal(day.status,200);
  const closed=day.out.trades.filter(t=>t.closedOnDay);
  assert.equal(closed.length,2);
  const position=closed.find(t=>t.symbol==='EURUSD');
  assert.deepEqual([position.qty,position.entry,position.exit,position.openedAt,position.closedAt],
    [1,101,102.5,'2026-11-30T19:00:00.000Z','2026-11-30T23:10:00.000Z']);
  assert.equal(calendarCash(closed.map(t=>calendarTradeCash(t.brokerDetails,t.manualCash)),2).text,'$89.25');
  const history=await call('/api/workspace?page=history');
  assert.equal(history.status,200);
  assert.equal(history.out.trades.length,4);
  assert.ok(history.out.trades.some(t=>t.id===position.id && t.brokerDetails.mt5Deals.length===4));
  const journal=await call('/api/streak/journal');
  assert.equal(journal.status,200);
  assert.deepEqual(journal.out.trades.map(x=>x.id).sort(),history.out.trades.map(x=>x.id).sort());
  const month=await call('/api/calendar/month?month=2026-11');
  assert.equal(month.status,200,JSON.stringify(month));
  assert.equal(month.out.tradeCount,4);
  assert.deepEqual(month.out.cashPerformance,{scored:4,wins:1,losses:2,flat:1,winRate:25,
    amounts:[{currency:'USD',averageWin:109.5,averageLoss:-15.125,largestWin:109.5,largestLoss:-20.25}]});
  assert.equal(calendarCash(month.out.days.flatMap(d=>d.cash),4).text,'$79.25');
  assert.equal((await call('/api/calendar/month?month=2026-12')).out.tradeCount,0);
  assert.equal((await call('/api/calendar/month?month=2026-11',null,stranger)).out.tradeCount,0);
  const separateAccount=await call(mtPath,{...upload,text:csv.replaceAll('570789','570790')});
  assert.equal(separateAccount.out.imported,3);
});
