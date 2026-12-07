import { calendarCash, calendarTradeCash } from '../../../src/config/trade-cash.js';
export { calendarCash, calendarTradeCash };

const percent = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** Both calendar surfaces render these same tiles from the month API. */
export function calendarMonthlyPerformance(summary) {
  const allCash = (summary?.days ?? []).flatMap(day => day.cash ?? []);
  const total = calendarCash(allCash, summary?.tradeCount);
  const covered = allCash.reduce((n, row) => n + row.count, 0);
  const performance = summary?.cashPerformance;
  const money = key => calendarCash((performance?.amounts ?? []).flatMap(row =>
    Number.isFinite(row[key]) ? [{currency:row.currency,count:1,gross:row[key],net:row[key],complete:true}] : []),0).text;
  const coverage = performance && performance.scored < summary.tradeCount
    ? 'Net cash recorded for '+performance.scored+' of '+summary.tradeCount+' closed trades.' : 'Based on recorded net cash.';
  const tone = total.state > 0 ? 'is-win' : total.state < 0 ? 'is-loss' : total.state === 0 ? 'is-flat' : '';

  return [
    ['Monthly P&L',total.text,tone,total.note],
    ['Closed trades',summary?.tradeCount ?? '—'],
    ['Winning trades',performance?.scored ? performance.wins : '—'],
    ['Losing trades',performance?.scored ? performance.losses : '—'],
    ['Win rate (net cash)',performance?.winRate == null ? '—' : percent.format(performance.winRate)+'%','',performance ? coverage : ''],
    ['Cash coverage',summary?.tradeCount ? covered+' of '+summary.tradeCount : '—'],
    ['Average win',money('averageWin'),'is-win'],
    ['Average loss',money('averageLoss'),'is-loss'],
    ['Largest win',money('largestWin'),'is-win'],
    ['Largest loss',money('largestLoss'),'is-loss'],
    ['Closed-trade days',summary?.tradingDays ?? '—'],
    ['Most traded asset',summary?.mostTraded ?? '—'],
  ];
}

/** Plain-words meaning of the cash labels, shown when the month has trades with missing money amounts. */
export const cashLabelHelp = [
  ['Partial cash data', 'Some of that day\u2019s trades have a money amount and some do not, or commission and swap are missing. The total counts only what is saved, so it can be off by the missing amounts.'],
  ['Cash not recorded', 'None of that day\u2019s trades have a money amount, usually because they were logged by hand with a result in R only. Ledgerline does not guess money from R.'],
  ['Before charges', 'The broker gave the profit but not commission or swap, so the amount is shown before those costs.'],
  ['How to fix it', 'Open the trade in Trade history and add its net P&L, or import the broker report for that account, which carries the amounts. Nothing is lost while a label shows: the trade is still counted.'],
];

export function monthNeedsCashHelp(summary) {
  if (!summary?.tradeCount) return false;
  const total = calendarCash((summary.days ?? []).flatMap(day => day.cash ?? []), summary.tradeCount);
  return total.partial || total.text === '\u2014';
}
