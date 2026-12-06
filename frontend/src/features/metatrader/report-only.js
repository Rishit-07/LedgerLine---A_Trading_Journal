import { dashboardMonthCash, formatBrokerAmount } from '../../pages/broker-profit.js';

const el = (tag, text) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  return node;
};

export function summarizeReportRows(rows, date = '') {
  const byDay = new Map();
  const totals = new Map();
  let selectedCount = 0, unknownCurrency = 0;
  for (const trade of rows) {
    const day = trade.closedAt.slice(0, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
    if (date && day !== date) continue;
    selectedCount++;
    if (!Number.isFinite(trade.profit)) continue;
    if (!/^[A-Z]{3}$/.test(trade.currency ?? '')) { unknownCurrency++; continue; }
    const total = totals.get(trade.currency) ?? { currency: trade.currency, count: 0, profit: 0 };
    total.profit += trade.profit;
    total.count++;
    totals.set(trade.currency, total);
  }
  return { byDay, selectedCount, unknownCurrency, totals: [...totals.values()].sort((a,b)=>a.currency.localeCompare(b.currency)) };
}

export function createReportOnlyView() {
  const element = el('section');
  element.className = 'mt-report-only';
  element.hidden = true;
  element.setAttribute('aria-label', 'Selected report only');
  return {
    element,
    clear() { element.hidden = true; element.replaceChildren(); },
    showMessage(message) {
      const status = el('p',message);
      status.setAttribute('role','status');
      element.replaceChildren(status);
      element.hidden = false;
    },
    showReport(filename, report) {
      const rows = Array.isArray(report.trades) ? report.trades : [];
      const days = [...summarizeReportRows(rows).byDay].sort(([a],[b])=>b.localeCompare(a));
      const date = el('select');
      date.setAttribute('aria-label','Closed date in the report');
      date.add(new Option('All dates in this report',''));
      for (const [day,count] of days) date.add(new Option(day+' · '+count+' closed',day));
      const summary = el('p');
      summary.setAttribute('role','status');
      const amounts = el('p');
      const list = el('ol');
      const actions = el('div');actions.className='mt-actions';
      let page = 0;
      const step = (label, delta) => {
        const b=el('button',label);b.className='btn btn-secondary';b.type='button';
        b.onclick=()=>{page+=delta;paint();};return b;
      };
      const prev=step('Previous',-1), next=step('Next',1), pageLabel=el('span');
      actions.append(prev,pageLabel,next);
      function paint() {
        const filtered=rows.filter(t=>!date.value||t.closedAt.startsWith(date.value));
        const data=summarizeReportRows(rows,date.value);
        const cash=dashboardMonthCash(data.totals,data.selectedCount);
        summary.textContent=data.selectedCount+' closed '+(data.selectedCount===1?'trade':'trades')+
          (date.value?' on '+date.value:' in this report')+'.';
        amounts.textContent=cash.value==='—'?'No cash total with a known currency for this selection.'
          :'Reported P&L before separate charges: '+cash.value+(cash.others?' · '+cash.others:'')+'.';
        if(data.unknownCurrency) amounts.textContent+=' Amounts with no currency are not added to the total.';
        list.replaceChildren(...filtered.slice(page*10,page*10+10).map(t=>{
          const row=el('li');
          row.append(el('strong',t.symbol+' · '+t.side),
            el('span','Opened '+t.openedAt.replace('T',' ')+' · Closed '+t.closedAt.replace('T',' ')),
            el('span','Volume '+(t.qty??'—')+' · Entry '+t.entry+' · Exit '+t.exit),
            el('span',formatBrokerAmount(t.profit,t.currency)??'Profit not supplied'));
          return row;
        }));
        const pages=Math.ceil(filtered.length/10);
        actions.hidden=pages<2;
        prev.disabled=page<1;next.disabled=page+1>=pages;
        pageLabel.textContent='Page '+(page+1)+' of '+pages;
      }
      date.onchange=()=>{page=0;paint();};
      const statement=report.statement;
      const statementRows=[];
      const snapshot = value => statement?.currency==='USD' && Number.isFinite(value)
        ? new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(value)
        : formatBrokerAmount(value,statement?.currency);
      if (Number.isFinite(statement?.balance)) statementRows.push(el('p','Account balance stated in the file: '+snapshot(statement.balance)+'. This is not a live balance.'));
      if (Number.isFinite(statement?.netProfit)) statementRows.push(el('p','Net P&L stated for the full report: '+snapshot(statement.netProfit)+'.'));
      element.replaceChildren(el('h4','Report only: '+filename),
        el('p','Only the selected file is shown. Nothing was added to your journal. Dates and times are as printed in the report.'),
        ...statementRows,date,summary,amounts,list,actions);
      if(report.skippedCount) element.append(el('p',report.skippedCount+' rows could not be read as closed trades.'));
      element.hidden=false;
      paint();
    },
  };
}
