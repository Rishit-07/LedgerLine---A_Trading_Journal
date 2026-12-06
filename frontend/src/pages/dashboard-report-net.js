import { dashboardMonthCash } from './broker-profit.js';
import { dashboardMonthResult } from './dashboard-overview.js';
import { MAX_REPORT_BYTES } from '../features/metatrader/report-batch.js';
import { readMetaTraderReport } from '../features/metatrader/report-file.js';

export function dashboardReportNet(statement) {
  const currency = statement?.currency;
  const amount = statement?.netProfit;
  if (!/^[A-Z]{3}$/.test(currency ?? '') || !Number.isFinite(amount)) return null;
  const pieces = new Intl.NumberFormat('en-US', {
    style: 'currency', currency,
    currencyDisplay: currency === 'USD' ? 'symbol' : 'code',
    signDisplay: 'exceptZero',
  }).formatToParts(amount);
  return {
    label: 'Net P&L · selected report · ' + currency,
    value: pieces.map(({value})=>value).join(''),
    tone: pieces.some(({type})=>type==='minusSign')?'negative':pieces.some(({type})=>type==='plusSign')?'positive':'neutral',
    note: 'Net P&L printed for the full report period. Only this headline uses the file; other dashboard figures still use your journal.',
    others: '',
  };
}

export function dashboardJournalResult(data) {
  const cash = dashboardMonthCash(data.monthlyBrokerProfit,data.monthlyClosedCount);
  if (cash.value !== '—') return { ...cash, label: cash.label.replace('broker P&L','reported P&L') };
  const scored = dashboardMonthResult(data.monthlyBooked, data.monthlyClosedCount, data.monthlyScoredCount);
  if (scored.value !== '—') return {
    ...scored, label:'This month’s result · R', note:'No broker cash P&L available. '+scored.note, others:'',
  };
  return { ...cash, label:'This month’s result' };
}

export function bindDashboardReportNet(page, request, signal) {
  const one = (selector) => page.querySelector(selector);
  const label = one('[data-month-label]'), result = one('[data-month-result]'), note = one('[data-month-note]');
  const other = one('[data-month-broker-profit]'), controls = one('[data-dashboard-report-controls]');
  const pick = one('[data-choose-dashboard-report]'), file = one('[data-dashboard-report-file]');
  const back = one('[data-clear-dashboard-report]'), status = one('[data-dashboard-report-status]');
  let active = null, journal = null;
  const render = () => {
    const info = active ?? journal;
    if (!info) return;
    label.textContent=info.label;
    result.textContent=info.value;
    result.dataset.resultTone=info.tone;
    note.textContent=info.note;
    other.textContent=info.others?'Other currencies: '+info.others:'';
    other.hidden=!info.others;
    back.hidden=!active;
  };
  const announce = message => { status.textContent=message;status.hidden=!message; };
  if (request) {
    controls.hidden = false;
    pick.addEventListener('click',()=>file.click(),{signal});
    back.addEventListener('click',()=>{
      active=null;announce('');render();pick.focus();
    },{signal});
    file.addEventListener('change',async()=>{
      const selected=file.files?.[0];
      file.value='';
      if (!selected || pick.disabled) return;
      active=null;render();
      if (!selected.size || selected.size>MAX_REPORT_BYTES) {
        announce('Choose a non-empty MetaTrader report under 1.5 MB.');return;
      }
      pick.disabled=true;
      announce('Reading the selected report…');
      try {
        const report=await request('/api/metatrader','POST',{action:'preview', summaryOnly:true, text:await readMetaTraderReport(selected)});
        if (signal?.aborted || !page.isConnected) return;
        active=dashboardReportNet(report.statement);
        render();
        announce(active?'Showing net P&L from '+selected.name+'. No trades were imported.'
          :'This file doesn’t state net P&L in a known currency. Showing your journal result instead.');
      } catch(error) {
        if (!signal?.aborted && page.isConnected) announce(error.message||'Could not read this report.');
      } finally { pick.disabled=false; }
    },{signal});
  }
  return (data) => { journal=dashboardJournalResult(data);render(); };
}
