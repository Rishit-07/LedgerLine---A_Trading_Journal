import { countMetric } from '../microinteractions.js';
import { calendarCash } from './calendar-cash.js';
import { dashboardMonthCash } from './broker-profit.js';
import { dashboardMonthResult } from './dashboard-overview.js';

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
    label: 'Net P&L · last imported report · ' + currency,
    value: pieces.map(({value})=>value).join(''),
    tone: pieces.some(({type})=>type==='minusSign')?'negative':pieces.some(({type})=>type==='plusSign')?'positive':'neutral',
    note: 'For the full report period, not this month alone. Other dashboard figures still use your journal.',
    others: '',
  };
}

export function dashboardJournalResult(data) {
  if (Array.isArray(data.monthlyCash) && data.monthlyCash.length) {
    const cash=calendarCash(data.monthlyCash,data.monthlyClosedCount);
    if (cash.text !== '—') return {label:'This month’s journal cash P&L',value:cash.text,
      tone:cash.state<0?'negative':cash.state>0?'positive':'neutral', note:cash.note, others:'',usesSharedCash:true};
  }
  const cash = dashboardMonthCash(data.monthlyBrokerProfit,data.monthlyClosedCount);
  if (cash.value !== '—') return { ...cash, label: cash.label.replace('broker P&L','reported P&L') };
  const scored = dashboardMonthResult(data.monthlyBooked, data.monthlyClosedCount, data.monthlyScoredCount);
  if (scored.value !== '—') return {
    ...scored, label:'This month’s result · R', note:'No broker cash P&L available. '+scored.note, others:'',
  };
  return { ...cash, label:'This month’s result' };
}

export function dashboardHeadline(data) {
  const journal = dashboardJournalResult(data);
  const statement = dashboardReportNet(data.latestStatementNet);
  if (!statement) return journal;
  const monthly = journal.value==='—' ? 'Not available' : journal.value +
    (journal.label.endsWith('· R')||journal.usesSharedCash?'':' before charges');
  return { ...statement, journalNote: 'Journal this month: ' + monthly +
    (journal.others?' · '+journal.others:'')+'.'+(journal.usesSharedCash?' '+journal.note:'') };
}

export function paintDashboardHeadline(page, data) {
  const info=dashboardHeadline(data);
  const one=selector=>page.querySelector(selector);
  const label=one('[data-month-label]');
  const result=one('[data-month-result]');
  const previous=label.textContent===info.label ? result.dataset.metricValue : undefined;
  label.textContent=info.label;
  if(previous!==info.value) {
    result.dataset.metricValue=info.value;
    // Always reveal money from blank; never show part of an old amount as the new P&L.
    countMetric(result,info.value,undefined,{actualOnly:true});
  }
  result.dataset.resultTone=info.tone;
  one('[data-month-note]').textContent=info.note;
  const other=one('[data-month-broker-profit]');
  other.textContent=info.journalNote ?? (info.others ? 'Other currencies: ' + info.others : '');
  other.hidden=!other.textContent;
}
