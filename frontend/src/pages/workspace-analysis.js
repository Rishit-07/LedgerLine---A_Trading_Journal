import { slideContent } from '../microinteractions.js';
import {aiPanel} from './ai-panel.js';
import {fileCard,fileAction,startedDownload,downloadFile} from '../components/file-actions.js';
import { paginate } from './pagination.js';
import { node, select, button, stat, metric, message, number, formatDate, signedR, tradeResultLabel, rate, markets, fillTradeOptions, submit, closedSummary } from './workspace-ui.js';
import { readTradeCsv } from './trade-csv.js';
import { bindBrokerCsv } from '../features/metatrader/broker-csv.js';
import { createImportMotion } from '../features/metatrader/import-motion.js';
import { tradeChart } from './history-chart.js';
import { equitySeries, paintEquity, paintOutcomes, paintTradeHeatmap, sparkline } from './history-charts.js';
import './history-charts.css';
import './trade-states.css';
import { paintTradeState, tradeHistoryState, importReceipt } from './trade-state.js';
import { tradeScreenshots } from '../components/trade-screenshots.js';
import { openCloseTrade } from './close-trade.js';
import { brokerAmountRows } from './broker-profit.js';
import { calendarCash, calendarTradeCash } from './calendar-cash.js';
import { openManualTradeCash } from './manual-trade-cash.js';
import { bindRouteFilter, routeFilterTrigger } from '../components/route-filters.js';
import '../components/route-filters.css';
import { bindWorkspaceOverflow, workspaceOverflowMarkup } from '../components/workspace-overflow.js';

const sessionDate = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',dateStyle:'short'});

function groupSetups(closed) {
  const groups = new Map();
  for (const trade of closed) {
    const key = trade.setup || 'No setup recorded';
    const group = groups.get(key) ?? { count:0,total:0 };
    group.count++; group.total += trade.result; groups.set(key,group);
  }
  return [...groups].sort((a,b) => b[1].total/b[1].count - a[1].total/a[1].count);
}
function setups(list, trades) {
  const groups = groupSetups(trades);
  list.replaceChildren(...groups.map(([label,value]) => stat(label,signedR(value.total/value.count),value.count + ' closed')));
  if (!groups.length) list.append(message('Close trades to compare setups.'));
}
const log = '<a class="btn btn-primary" href="/dashboard#log-trade">Log a trade</a>';
const tradeOptions = Object.entries(markets).map(([value,name]) => `<option value="${value}">${name}</option>`).join('');
const tradeSourceLabel = value => ({
  report: 'MetaTrader report',
  live: 'MetaTrader live sync',
  journal: 'Journal or CSV',
})[value] ?? 'Not recorded';

export const history = {
  title:'Trade history', description:'Every trade you have logged. Filter it, chart it, and open any one to review.', action:log,
  content:`<p class="trade-state" data-trade-connection role="status" hidden></p>
  <section class="n-out ws-card trade-account-empty" data-trade-account-empty aria-labelledby="trade-account-empty-heading" hidden>
    <h2 id="trade-account-empty-heading">No trades yet</h2>
    <p>Log your first trade or import a CSV to get started.</p>
    <div class="ws-actions" data-trade-empty-actions>
      ${log}<button class="btn btn-secondary" type="button" data-empty-import>Import CSV</button>
    </div>
  </section>
  <div class="trade-history-loaded" data-trade-history-loaded>
  <section class="n-out ws-card history-filter-bar" aria-label="Filter trades">
    <div class="ws-filter-grid"><label>Find trades<input data-history-search type="search" placeholder="Search by symbol or setup"></label></div>
    <details class="history-more route-filter" data-history-more>
      ${routeFilterTrigger()}
      <div class="history-more-filters route-filter-panel" role="group" aria-label="Trade filters">
        <label>Market<select data-history-market><option value="">All markets</option>${tradeOptions}</select></label>
        <div class="ws-actions ws-history-filters" data-motion-tabs role="group" aria-label="Trade result">
          <button class="btn btn-secondary route-filter-option" type="button" data-history-result="all" aria-pressed="true">All trades</button>
          <button class="btn btn-secondary route-filter-option" type="button" data-history-result="wins" aria-pressed="false">Wins</button>
          <button class="btn btn-secondary route-filter-option" type="button" data-history-result="losses" aria-pressed="false">Losses</button>
          <button class="btn btn-secondary route-filter-option" type="button" data-history-result="open" aria-pressed="false">Open trades</button>
        </div>
        <button class="btn btn-secondary route-filter-option" type="button" data-history-clear>Clear filters</button>
      </div>
    </details>
    <p class="route-filter-selection history-filter-selection" data-history-filter-selection hidden></p>
  </section><div class="ws-metric-grid ws-history-metrics" data-history-metrics></div><div class="ws-columns ws-wide-left">
    <section class="n-out ws-card"><div class="ws-section-head"><h2>Equity curve in R</h2><strong class="n-in history-total" data-history-total hidden></strong></div>
      <p>Cumulative R for trades matching your filters</p><div class="hc-equity" data-history-chart role="img" aria-label="Cumulative trading results in R" aria-describedby="history-curve-summary"></div><p id="history-curve-summary" class="ws-empty" data-curve-empty></p></section>
    <section class="n-out ws-card"><h2>Average R by setup</h2><p>Which of your setups actually pays</p><div class="ws-stack" data-history-setups></div></section>
  </div>
  <section class="hc-extra" aria-label="Trade breakdown">
    <article class="n-out ws-card"><h2>Outcome mix</h2><div data-history-outcomes></div></article>
    <article class="n-out ws-card"><h2>Trading activity</h2><p>Entries over 28 days, ending on the latest matching trade. Stronger color means more trades.</p><div data-history-heat></div></article>
  </section>
  <section class="n-out ws-card history-review" data-history-detail aria-label="Selected trade"><div data-detail-trade></div></section>
  <section class="n-out ws-card" id="export" tabindex="-1" aria-labelledby="history-trades-title"><div class="ws-section-head"><h2 id="history-trades-title">All trades</h2>${workspaceOverflowMarkup('<button class="btn btn-secondary route-filter-option" type="button" data-trades-import>Import CSV</button><button class="btn btn-secondary route-filter-option" type="button" data-trades-export>Export CSV</button>')}</div>
    <p class="dash-muted">R measures the original risk. Cash comes from recorded broker amounts or a net amount entered by you. Verified copies are not counted or exported here. Open a trade to see its source, prices, volume and charges.</p>
    <div class="trade-state" data-trade-empty role="status" hidden></div>
    <div class="ws-actions trade-empty-actions" data-trade-empty-actions hidden>
      ${log}<button class="btn btn-secondary" type="button" data-empty-import>Import CSV</button>
    </div><p data-export-status role="status"></p>
    <div class="ws-table-wrap" role="region" aria-label="Trade history table" tabindex="0"><table class="history-trades" data-trade-table><thead><tr><th>Date</th><th>Symbol</th><th>Setup</th><th>Result</th><th>Rules kept</th><th>Review</th></tr></thead><tbody></tbody></table></div>
    <div class="ws-actions" data-history-pager></div>
    <details data-preserved-copies hidden><summary>Preserved copies</summary><p>These original records and notes stay available but are not counted in totals.</p>
      <div data-preserved-list></div></details>
  </section>
  </div>
  <dialog class="n-out dash-dialog" data-import-dialog aria-labelledby="ws-import-title">
    <div class="dash-dialog-header"><h2 id="ws-import-title">Import CSV</h2><form method="dialog"><button class="btn btn-secondary" aria-label="Close import">×</button></form></div>
    <p class="trade-state" data-trade-state="offline" data-import-offline role="status" hidden>You’re offline. Reconnect before submitting an import.</p>
    <div class="ws-actions" aria-label="CSV format"><button type="button" class="btn btn-secondary" aria-pressed="true" data-native-csv>LedgerLine CSV</button><button type="button" class="btn btn-secondary" aria-pressed="false" data-broker-csv>Broker or prop-firm CSV</button></div>
    <section data-native-csv-panel><p class="dash-muted">Import up to 100 trades from the last 48 hours using the Ledgerline export columns. A blank Result R keeps a position open.</p>
    <form class="ws-form" data-import-form><label>Trade CSV<input name="file" type="file" accept=".csv,text/csv" required></label>
      <button class="btn btn-primary">Import trades</button></form><p class="trade-state" role="status" data-import-status hidden></p></section><section data-broker-csv-panel hidden></section>
  </dialog>`,
  bind(page,{data,request,reload,signal}) {
    const market = select(page,'[data-history-market]');
    const filters = [...page.querySelectorAll('[data-history-result]')];
    const search = select(page,'[data-history-search]');
    const activeFilters = select(page,'[data-history-filter-selection]');
    const more = bindRouteFilter(select(page,'[data-history-more]'), 'Trade filters', activeFilters);
    const body = select(page,'tbody');
    const empty = select(page,'[data-trade-empty]');
    const accountEmpty = select(page,'[data-trade-account-empty]');
    const loadedHistory = select(page,'[data-trade-history-loaded]');
    const connection = select(page,'[data-trade-connection]');
    let lastLoadedAt = new Date();
    const refresh = async () => { const next = await reload(); lastLoadedAt = new Date(); return next; };
    const table = select(page,'[data-trade-table]');
    const tableRegion = table.closest('.ws-table-wrap');
    const chart = select(page,'[data-history-chart]');
    const curveEmpty = select(page,'[data-curve-empty]');
    const pager = select(page,'[data-history-pager]');
    const reviewPanel = select(page,'[data-history-detail]');
    const detail = select(page,'[data-detail-trade]');
    const exportButton = select(page,'[data-trades-export]');
    const csvActions = bindWorkspaceOverflow(exportButton.closest('details'), 'Trade CSV actions');
    const historyDate = new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:data.account.timezone??'Asia/Kolkata'});
    const selectedMarkets = data.account.markets;
    if (selectedMarkets.length > 1) market.add(new Option('My markets','preferred'));
    const requested = new URLSearchParams(location.search).get('tradeId');
    const exportShortcut=location.hash==='#export';
    if (exportShortcut || (requested && data.trades.some((trade)=>trade.id===requested))) market.value='';
    let current = [], position = 0, resultFilter = 'all', selected, selectedId=requested, preservedSelection;
    const copies = select(page,'[data-preserved-copies]');
    copies.hidden = !data.preservedCopies;
    copies.addEventListener('toggle',async()=>{
      if (!copies.open || copies.dataset.loaded) return;
      const list = select(copies,'[data-preserved-list]');
      list.textContent='Loading saved copies…';
      try {
        const {trades}=await request('/api/workspace?page=history&copies=1','GET');
        copies.dataset.loaded='true';
        list.replaceChildren(...trades.map(t=>button(t.symbol+' · '+formatDate(t.openedAt),()=>{
          preservedSelection=t; review(t);reviewPanel.scrollIntoView({block:'nearest'});
        })));
      } catch (error) { list.textContent=error.message; }
    });
    function review(trade) {
      selected=trade;selectedId=trade?.id;
      for(const item of body.querySelectorAll('[data-review-id]')) item.setAttribute('aria-pressed',String(item.dataset.reviewId===selectedId));
      if(!trade){detail.replaceChildren(node('h2','Trade review'),message('Select a trade to review it.'));return;}
      const chartColumn=node('div','','history-review-chart');
      const heading=node('header','','ws-section-head');
      const caption=node('div');
      const title=node('h2',trade.symbol); title.tabIndex=-1;
      caption.append(title,node('p',[markets[trade.market],trade.side,trade.setup,formatDate(trade.openedAt)].filter(Boolean).join(' · ')));
      heading.append(caption,node('strong',tradeResultLabel(trade),'n-in history-total '+(trade.result>0?'is-win':trade.result<0?'is-loss':'')));
      chartColumn.append(heading,tradeScreenshots(trade,request),tradeChart(trade,request));
      const rail=node('aside','','history-review-rail');
      const metrics=node('div','','trade-detail-metrics');
      metrics.append(...[['Source',tradeSourceLabel(trade.tradeSource)],['Side',trade.side],['Result',tradeResultLabel(trade)],
        ['Entry',trade.entry],['Exit',trade.exit],['Stop',trade.stop],['Target',trade.target]]
        .map(([label,value])=>stat(label,typeof value==='number'?number.format(value):value??'—')));
      if (Number.isFinite(trade.qty)) metrics.append(stat('Volume',String(trade.qty)));
      rail.append(metrics);
      if(trade.duplicateOf) {
        const original=node('a','Open counted trade','btn btn-secondary');
        original.href='/history?'+new URLSearchParams({tradeId:trade.duplicateOf});
        rail.append(node('p','Preserved copy · not counted in totals','dash-muted'),original);
      }
      const cash=calendarCash([calendarTradeCash(trade.brokerDetails,trade.manualCash)],1);
      if(cash.text!=='—') rail.append(stat(trade.manualCash?'Manually recorded net P&L':'Cash P&L',cash.text));
      const amounts=brokerAmountRows(trade.brokerDetails);
      if(amounts.length){
        const figures=node('div','','trade-detail-metrics');
        figures.append(...amounts.map(([label,value])=>stat(label,value)));
        rail.append(node('h3','Broker-reported amounts'),node('p','Profit is shown before the charges listed separately.','dash-muted'),figures);
      }
      const broker=trade.brokerDetails;
      if(broker?.mt5Deals?.length || broker?.comment || broker?.dealId || broker?.orderId || broker?.ticketId) {
        const details=node('details','','n-in ws-list-card');
        details.append(node('summary','MT5 execution details'));
        for(const [label,key] of [['Position','mt5PositionId'],['Order','orderId'],['Deal','dealId'],['Ticket','ticketId'],['Comment','comment']])
          if(broker[key]) details.append(node('p',label+': '+broker[key]));
        if(broker.mt5Deals?.length) {
          const executions=node('ul','','ws-stack');
          for(const deal of broker.mt5Deals) {
            const text='Deal '+deal.dealId+(deal.orderId?' · Order '+deal.orderId:'')+
              ' · '+deal.direction+' · '+deal.volume+' @ '+deal.price;
            const row=node('li',text);
            if(deal.comment) row.append(node('p',deal.comment,'dash-muted'));
            executions.append(row);
          }
          details.append(executions);
          paginate(executions,'MT5 executions');
        }
        rail.append(details);
      }
      if(trade.closedAt && trade.result == null)rail.append(node('p','This trade is closed. Without a usable original stop, it has no R result and is excluded from R-based statistics.','dash-muted'));
      rail.append(node('h3','Rules followed'));
      if(trade.checks){
        const progress=node('progress');progress.max=trade.checks;progress.value=trade.kept;
        progress.setAttribute('aria-label','Rules followed');
        rail.append(progress,node('small',trade.kept+' of '+trade.checks));
      }else rail.append(node('p','No rules recorded.','dash-muted'));
      rail.append(node('h3','Trade note'),node('p',trade.note || 'No journal note for this trade.','n-in ws-list-card'));
      const links = node('div','','ws-actions');
      if (!trade.closedAt) links.append(button('Close trade',()=>openCloseTrade(page,trade,request,async()=>{
        Object.assign(data,await refresh());paint();
      })));
      if(trade.closedAt&&trade.canEditCash&&!trade.duplicateOf) links.append(button(trade.manualCash?'Edit cash P&L':'Add cash P&L',()=>openManualTradeCash(page,trade,request,async()=>{
        Object.assign(data,await refresh());paint();
      })));
      const journal = node('a','Open journal','btn btn-primary');
      journal.href='/journal?'+new URLSearchParams({tradeId:trade.id});links.append(journal);
      if (trade.closedAt) {
      }
      if (!trade.reviewed) links.append(button('Mark reviewed',async (event) => {
        const target = event.currentTarget; target.disabled=true;
        try { await request('/api/streak/review','POST',{tradeId:trade.id}); trade.reviewed=true; target.remove(); }
        catch (error) { links.append(node('p',error.message)); target.disabled=false; }
      }));
      links.hidden = !navigator.onLine;
      links.dataset.tradeWriteActions = '';
      rail.append(links);detail.replaceChildren(chartColumn,rail);
    }
    function paint(direction = 0) {
      const term = search.value.toLowerCase().trim();
      current = data.trades.filter((trade) => (!market.value || (market.value==='preferred' ? selectedMarkets.includes(trade.market) : trade.market===market.value)) &&
        (!term || (trade.symbol+' '+(trade.setup??'')).toLowerCase().includes(term)) &&
        ({ all:true,wins:trade.result>0,losses:trade.result<0,open:!trade.closedAt })[resultFilter]);
      filters.forEach((item)=>item.setAttribute('aria-pressed',String(item.dataset.historyResult===resultFilter)));
      const applied = [market.value && market.selectedOptions[0]?.textContent, resultFilter !== 'all' && filters.find(item => item.dataset.historyResult === resultFilter)?.textContent].filter(Boolean);
      more.set({ count: applied.length, selection: applied.join(', ') });
      activeFilters.hidden = !applied.length;
      table.hidden = tableRegion.hidden = !current.length;
      const state = tradeHistoryState({online:navigator.onLine,total:data.trades.length,visible:current.length,hasOlder:data.hasOlder});
      const copy = {
        filtered: ['No trades match these filters.','Try changing the market, result or search.'],
        limited: ['Showing matches from your latest 500 trades.'],
      }[state] ?? [''];
      paintTradeState(empty,state,...copy);
      accountEmpty.hidden = state !== 'empty';
      loadedHistory.hidden = state === 'empty' || state === 'offline';
      exportButton.disabled = !current.length;
      body.replaceChildren(...current.slice(position*10,position*10+10).map((trade) => {
        const row = node('tr');
        const identity=node('td');
        identity.append(node('span',trade.side,'history-side '+(trade.side==='short'?'is-short':'')),node('strong',trade.symbol));
        const rules=node('td');
        if(trade.checks){
          const meter=node('progress');
          meter.max=trade.checks;meter.value=trade.kept;meter.setAttribute('aria-label',trade.kept+' of '+trade.checks+' rules kept');
          meter.className=trade.kept<trade.checks?'is-loss':'is-win';
          rules.append(meter,node('small',trade.kept+'/'+trade.checks));
        }else rules.textContent='—';
        const resultCell=node('td');
        resultCell.append(node('span',tradeResultLabel(trade),trade.result>0?'is-win':trade.result<0?'is-loss':''));
        const amount=calendarCash([calendarTradeCash(trade.brokerDetails,trade.manualCash)],1);
        if(trade.closedAt) resultCell.append(node('br'),node('small',amount.text==='—'?'Cash not recorded':
          amount.text+(trade.manualCash?' · manual':amount.partial?' · before charges':''),'dash-muted'));
        row.append(node('td',historyDate.format(new Date(trade.closedAt ?? trade.openedAt))),identity,node('td',trade.setup||'—'),resultCell,rules);
        const action=node('td');
        const open=button('Review',() => {
          review(trade);
          detail.querySelector('h2')?.focus({preventScroll:true});
          reviewPanel.scrollIntoView({block:'nearest'});
        });
        open.setAttribute('aria-label','Review '+trade.symbol+' trade');
        open.dataset.reviewId=trade.id;open.setAttribute('aria-pressed',String(trade.id===selectedId));
        action.append(open);row.append(action);return row;
      }));
      if (direction) slideContent(body, direction);
      const nextSelection=current.find((trade)=>trade.id===selectedId)??(preservedSelection?.id===selectedId?preservedSelection:null)??current[0];
      if (selected!==nextSelection || !detail.childElementCount) review(nextSelection);
      const total=Math.ceil(current.length/10);
      const previous=button('Previous',() => {position--;paint(-1);}); previous.disabled=position===0;
      const next=button('Next',() => {position++;paint(1);}); next.disabled=position>=total-1;
      pager.replaceChildren(previous,node('span',`Page ${position+1} of ${total}`),next); pager.hidden=total<2;
      const closed = current.filter(({result,closedAt}) => Number.isFinite(result) && closedAt).sort((a,b) => a.closedAt.localeCompare(b.closedAt));
      const {points,drawdown}=equitySeries(closed);
      const {sum,winRate,average}=closedSummary(current);
      const winners=closed.filter(({result})=>result>0),losers=closed.filter(({result})=>result<0);
      const grossWins=winners.reduce((total,{result})=>total+result,0);
      const grossLoss=-losers.reduce((total,{result})=>total+result,0);
      const color=(value)=>value>0?'is-win':value<0?'is-loss':'';
      const closedAll=current.filter(t=>t.closedAt);
      const cashTotal=calendarCash(closedAll.map(t=>calendarTradeCash(t.brokerDetails,t.manualCash)),closedAll.length);
      const netR=metric('Net R',signedR(sum),winners.length?'Best trade '+signedR(Math.max(...winners.map(({result})=>result))):'',color(sum));
      if(closed.length>1)netR.append(sparkline(points));
      select(page,'[data-history-metrics]').replaceChildren(
        metric('Cash P&L',cashTotal.text,cashTotal.note,color(cashTotal.state)),
        metric('Trades',String(current.length),current.filter(({closedAt})=>!closedAt).length+' open'),
        metric('Win rate (R)',rate(winRate),winners.length+' wins · '+losers.length+' losses'),
        metric('Average R',signedR(average),'Per trade with a recorded R',color(average)),
        netR,
        metric('Profit factor',grossLoss?number.format(grossWins/grossLoss):'—','Gross wins over gross losses'));
      const totalLabel=select(page,'[data-history-total]');
      totalLabel.hidden=sum===null;totalLabel.textContent=signedR(sum);
      paintEquity(chart,points);
      paintOutcomes(select(page,'[data-history-outcomes]'),current);
      paintTradeHeatmap(select(page,'[data-history-heat]'),current,data.account.timezone??'Asia/Kolkata');
      curveEmpty.textContent=closed.length ? 'Starts at 0R; ends at '+signedR(points.at(-1))+' across '+closed.length+
        (closed.length===1?' closed trade. ':' closed trades. ')+'Worst drawdown: '+signedR(drawdown)+'.'
        : 'No closed trades match this view. Closed trades appear here.';
      const groups=groupSetups(closed), setupList=select(page,'[data-history-setups]');
      const max=Math.max(1,...groups.map(([,value])=>Math.abs(value.total/value.count)));
      setupList.replaceChildren(...groups.map(([label,value])=>{
        const average=value.total/value.count;
        const row=node('div','','history-setup-row');
        const name=node('div');name.append(node('strong',label),node('small',value.count+' trades'));
        const progress=node('progress');progress.max=max;progress.value=Math.abs(average);
        progress.setAttribute('aria-label',label+' average '+signedR(average));
        progress.className=color(average);
        row.append(name,progress,node('strong',signedR(average),color(average)));
        return row;
      }));
      paginate(setupList,'History setups',6,resultFilter+market.value+term);
      if(!groups.length)setupList.append(message('Close trades to compare setups.'));
    }
    for(const control of [market,search]) control.addEventListener('input',() => {position=0;paint();});
    select(page,'[data-history-clear]').addEventListener('click',()=>{
      market.value='';search.value='';resultFilter='all';position=0;paint();
    });
    for(const control of filters)control.addEventListener('click',()=>{resultFilter=control.dataset.historyResult;position=0;paint();});
    const importDialog=select(page,'[data-import-dialog]');
    const importForm=select(page,'[data-import-form]');
    const importProgress=fileCard(importForm,{label:'Upload trade history',maxBytes:120000});
    const nativeButton=select(page,'[data-native-csv]'),brokerButton=select(page,'[data-broker-csv]');
    const nativePanel=select(page,'[data-native-csv-panel]'),brokerPanel=select(page,'[data-broker-csv-panel]');
    const nativeMotion=createImportMotion({screen:true});
    function viewHistory(){
      importDialog.close();
      const section = select(page,'#export');
      if (!loadedHistory.hidden) section.focus();
      else if (!accountEmpty.hidden) select(page,'[data-empty-import]').focus();
    }
    const nativeDone=button('View Trade History',viewHistory);
    nativeDone.hidden=true;
    select(page,'[data-import-status]').after(nativeDone);
    importForm.after(nativeMotion.element);
    importForm.addEventListener('change',()=>{if(!importForm.hasAttribute('aria-busy')){nativeMotion.reset();nativeDone.hidden=true;paintTradeState(select(page,'[data-import-status]'),'ready','');}});
    importDialog.addEventListener('close',()=>nativeMotion.reset());
    bindBrokerCsv(brokerPanel,{request,onViewHistory:viewHistory,onSaved:async()=>{Object.assign(data,await refresh());position=0;paint();}});
    for(const [button,isBroker] of [[nativeButton,false],[brokerButton,true]])button.addEventListener('click',()=>{
      nativeButton.setAttribute('aria-pressed',String(!isBroker));brokerButton.setAttribute('aria-pressed',String(isBroker));
      nativePanel.hidden=isBroker;brokerPanel.hidden=!isBroker;
    });
    fileAction(exportButton);
    const importButton = select(page,'[data-trades-import]');
    const emptyImport = select(page,'[data-empty-import]');
    function showImport(){
      if(!navigator.onLine || importDialog.open)return;
      csvActions.close({restore:true});
      importDialog.showModal();
    }
    importButton.addEventListener('click',showImport);
    emptyImport.addEventListener('click',showImport);
    function connectionChanged(){
      if (!page.isConnected) return;
      const offline = !navigator.onLine;
      paintTradeState(connection,'offline',offline ? 'You’re offline' : '',
        offline ? 'Showing the history already loaded at ' + lastLoadedAt.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}) + '. Reconnect to log, edit or import trades.' : '');
      importButton.disabled=offline;
      emptyImport.disabled=offline;
      importDialog.querySelector('[data-import-offline]').hidden=!offline;
      page.querySelectorAll('[data-trade-write-actions]').forEach(actions=>{actions.hidden=offline;});
      page.querySelectorAll('.workspace-heading a[href="/dashboard#log-trade"]').forEach(link=>{link.hidden=offline;});
      paint();
    }
    for(const event of ['online','offline']) addEventListener(event,connectionChanged,{signal});
    if(location.hash==='#import'){
      if(new URLSearchParams(location.search).get('csv')==='broker')brokerButton.click();
      showImport();
    }
    importForm.addEventListener('submit',(event)=>{
      const trigger=event.submitter;
      const status=select(page,'[data-import-status]');
      if(importForm.hasAttribute('aria-busy')){event.preventDefault();return;}
      return submit(event,status,async({file})=>{
        nativeMotion.reset();
        nativeDone.hidden=true;
        let records;
        try {
          if(!navigator.onLine)throw new Error('Reconnect before importing trades.');
          paintTradeState(status,'loading','Reading your CSV. No trades are being saved.');
          records=await readTradeCsv(file);
        } catch(error) {
          status.dataset.tradeState=navigator.onLine?'error':'offline';
          status.hidden=false;
          throw error;
        }
        const motion=nativeMotion.begin({rows:records,trigger});
        let done=0, added=0, repeats=0, unknown=0;
        const progress=()=>{importProgress(done,records.length);motion.update(done,records.length);
          paintTradeState(status,'loading',done+' of '+records.length+' rows confirmed.');};
        async function refreshHistory(){Object.assign(data,await refresh());position=0;paint();}
        progress();
        try {
          for(const trade of records){
            if(!navigator.onLine)throw Object.assign(new Error('You’re offline.'),{reason:'offline'});
            const row=await request('/api/trades','POST',{...trade,importReceipt:true});
            if(row?.saved!==true)throw new Error('The server did not confirm this row.');
            if(row.created===true) added++;
            else if(row?.created===false) repeats++;
            else unknown++;
            done++;progress();
          }
        } catch(error) {
          const reason=`${done} of ${records.length} rows confirmed. ${error.message}${error.reason==='offline' ? ' Check your history after reconnecting.' : ' You can retry the same file.'}`;
          status.dataset.tradeState=error.reason==='offline'?'offline':'error';
          motion.stop(reason);
          if(done)await refreshHistory().catch(()=>{});
          throw new Error(reason);
        }
        if(!unknown&&added)motion.success({count:added,detail:repeats ? repeats+' already in your journal' : 'Added to your journal'});
        else if(unknown)motion.success({title:'CSV import confirmed',detail:'The journal accepted these rows',count:done,unit:done===1?'ROW':'ROWS'});
        else motion.stop('No new trades were added. These rows are already in your journal.');
        importForm.reset();
        let refreshNote='';
        try{await refreshHistory();}catch{refreshNote=' Reopen Trade history if it hasn’t refreshed.';}
        nativeDone.hidden=false;
        status.dataset.tradeState='success';
        return (unknown ? done + ' rows confirmed.' : importReceipt(added,repeats)) + refreshNote;
      });
    });
    exportButton.addEventListener('click',() => {
      csvActions.close({restore:true});
      const escape=(value) => {
        const raw=String(value??'');
        const protectedValue=typeof value==='string' && /^[=+\-@\t\r]/.test(raw) ? "'"+raw : raw;
        return '"'+protectedValue.replaceAll('"','""')+'"';
      };
      const csv=[['Date','Symbol','Market','Side','Setup','Result R','Closed at','Source','Imported at','Cash P&L','Cash Currency','Cash Basis'],
        ...current.map((t)=>{
          const cash=calendarTradeCash(t.brokerDetails,t.manualCash);
          return [t.openedAt,t.symbol,t.market,t.side,t.setup,t.result,t.closedAt,tradeSourceLabel(t.tradeSource),t.importedAt,
            cash?(cash.complete?cash.net:cash.gross):null,cash?.currency,
            cash?(t.manualCash?'Manual net':cash.complete?'After recorded broker charges':'Before broker charges'):null];
        })]
        .map((row)=>row.map(escape).join(',')).join('\r\n');
      const status=select(page,'[data-export-status]');
      try{
        downloadFile('ledgerline-trade-history.csv', new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
        startedDownload(exportButton);
        status.textContent='Download requested. Check your browser’s downloads.';
      }catch{status.textContent='Could not start the download. Try exporting again.';}
    });
    connectionChanged();
    if(requested && /^[1-9][0-9]{0,17}$/.test(requested) && !data.trades.some(t=>t.id===requested)) {
      void request('/api/workspace?page=history&tradeId='+encodeURIComponent(requested),'GET').then(({trade})=>{
        if(trade && page.isConnected) { preservedSelection=trade;review(trade); }
      }).catch(()=>{});
    }
    if(exportShortcut){
      const section=select(page,'#export');
      requestAnimationFrame(()=>{
        if(!section.isConnected||location.hash!=='#export')return;
        if(!exportButton.disabled)csvActions.details.open=true;
        (exportButton.disabled?csvActions.trigger:exportButton).focus({preventScroll:true});
        if(!loadedHistory.hidden)section.scrollIntoView({block:'start'});
      });
    }
  }
};

export const mistake = {
  title:'Mistake lab',description:'Which habits cost you R, how often they happen, and the one fix to work on.',
  content:`<div class="ws-metric-grid" data-mistake-stats></div><div class="ws-columns">
    <section class="n-out ws-card"><h2>What your mistakes cost</h2><p>Select a habit to review its trades over the last 90 days.</p><div class="ws-stack" data-mistake-groups></div></section>
    <div class="learn-column"><section class="n-out ws-card"><small>Selected habit</small><h2 data-habit-title></h2>
      <p data-habit-caption></p><div class="habit-weeks" data-habit-weeks></div><div class="ws-stack" data-habit-trades></div></section>
    <section class="n-out ws-card"><h2>Tag a trade</h2>
      <form class="ws-form" data-mistake-form><label>Closed trade<select name="tradeId" required></select></label>
      <label>Habit<input name="kind" list="mistake-labels" maxlength="50" required></label><datalist id="mistake-labels"><option value="Moved stop"><option value="Chased entry"><option value="Oversized"><option value="Early exit"></datalist>
      <label>Review note<textarea name="note" maxlength="500" rows="3"></textarea></label><button class="btn btn-primary">Save tag</button></form>
      <p role="status" data-mistake-status></p></section></div></div><div data-mistake-ai></div>`,
  bind(page,{data,save,request}) {
    select(page,'[data-mistake-ai]').append(aiPanel({title:'AI habit insight',intro:'Reads your logged mistakes from the last 90 days and picks the one habit to work on, with a rule to try. It never talks about money.',label:'Read my habits',
      usage:data.insightUsage,last:data.insight,run:()=>request('/api/workspace?page=mistake','POST',{action:'ai-insight'})}));
    const form=select(page,'[data-mistake-form]');
    const closed=data.trades.filter((trade)=>trade.closedAt);
    const trades=new Map(closed.map((trade)=>[trade.id,trade]));
    fillTradeOptions(form.elements.tradeId,closed);
    if (!closed.length) {form.hidden=true; select(page,'[data-mistake-status]').textContent='Log a closed trade to start tagging mistakes.';}
    let entries=data.mistakes, selectedHabit;
    function paint() {
      const windowStart = new Date(Date.parse(data.today)-89*86400000).toISOString().slice(0,10);
      const recent=closed.filter((trade)=>sessionDate.format(new Date(trade.closedAt))>=windowStart);
      const tags=new Set(entries.map((entry)=>entry.tradeId));
      const flagged=closedSummary(recent.filter((trade)=>tags.has(trade.id)));
      const clean=closedSummary(recent.filter((trade)=>!tags.has(trade.id)));
      let streak=0;
      for (const trade of recent) { if(tags.has(trade.id)) break; streak++; }
      select(page,'[data-mistake-stats]').replaceChildren(metric('Flagged trade result',signedR(flagged.sum),'Last 90 days',flagged.sum<0?'is-loss':''),
        metric('Clean trades',signedR(clean.average),clean.closed.length+' trades'),metric('Flagged average',signedR(flagged.average),flagged.closed.length+' trades'),
        metric('Clean streak',String(streak),'Since the last flagged trade'));
      const groups=new Map();
      for(const entry of entries) {
        const trade=trades.get(entry.tradeId);
        if(!trade || sessionDate.format(new Date(trade.closedAt))<windowStart) continue;
        const group=groups.get(entry.kind)??[];
        group.push({entry,trade}); groups.set(entry.kind,group);
      }
      const list=select(page,'[data-mistake-groups]');
      const ranked=[...groups].map(([kind,rows])=>{
        const scores=rows.map(({trade})=>trade.result).filter(Number.isFinite);
        return {kind,rows,sum:scores.length?scores.reduce((a,b)=>a+b,0):null};
      }).sort((a,b)=>(a.sum??Infinity)-(b.sum??Infinity));
      if(!groups.has(selectedHabit)) selectedHabit=ranked[0]?.kind;
      const scale=Math.max(1,...ranked.map(({sum})=>Math.abs(sum)));
      list.replaceChildren(...ranked.map(({kind,rows,sum})=>{
        const choice=button('',()=>{selectedHabit=kind;paint();list.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});});
        choice.className='n-in habit-choice';
        choice.setAttribute('aria-pressed',String(kind===selectedHabit));
        const bar=node('progress');bar.max=scale;bar.value=Math.abs(sum ?? 0);bar.hidden=sum===null;bar.setAttribute('aria-label',signedR(sum));
        choice.append(node('strong',kind),node('span',signedR(sum),sum<0?'is-loss':sum>0?'is-win':''),bar,node('small',rows.length+' trades'));
        return choice;
      }));
      paginate(list,'Tagged habits',5);
      const examples=groups.get(selectedHabit)??[];
      select(page,'[data-habit-title]').textContent=selectedHabit??'No habit selected';
      select(page,'[data-habit-caption]').textContent=examples.length?'Occurrences per week · last eight weeks':'Tag a closed trade to see its pattern.';
      const weeks=Array(8).fill(0);
      for(const {trade} of examples){
        const age=Math.floor((Date.parse(data.today)-Date.parse(sessionDate.format(new Date(trade.closedAt))))/86400000);
        if(age>=0 && age<56)weeks[7-Math.floor(age/7)]++;
      }
      const chart=select(page,'[data-habit-weeks]');
      chart.hidden=!examples.length;
      chart.replaceChildren(...weeks.map((count,index)=>{
        const col=node('div');col.title=(index===7?'Last seven days':(7-index)+' weeks ago')+' · '+count+' occurrences';
        const bar=node('i');bar.style.height=Math.max(2,75*count/Math.max(1,...weeks))+'px';
        col.append(node('small',String(count)),bar);return col;
      }));
      const detail=select(page,'[data-habit-trades]');
      detail.replaceChildren(...examples.map(({entry,trade})=>{
        const link=node('a','','n-in ws-list-card');link.href='/history?tradeId='+encodeURIComponent(trade.id);
        link.append(node('strong',trade.symbol+' · '+signedR(trade.result)),node('small',entry.note||formatDate(trade.closedAt)));return link;
      }));
      paginate(detail,'Tagged trades',4,selectedHabit);
      if(!groups.size) list.append(message(!closed.length ? 'No closed trades to review yet.'
        : !recent.length ? 'No closed trades in the last 90 days.'
        : 'No mistake tags in the last 90 days. Use Tag a trade to track a habit.'));
    }
    form.addEventListener('submit',(event)=>submit(event,select(page,'[data-mistake-status]'),async(values)=>{
      const saved=await save(values); entries=[saved,...entries.filter((item)=>item.tradeId!==saved.tradeId || item.kind!==saved.kind)];
      form.reset(); paint(); return 'Mistake tag saved.';
    }));
    paint();
  }
};
