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
