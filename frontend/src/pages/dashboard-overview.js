const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

export function dashboardMonthResult(result, closedCount, scoredCount) {
  const coverage = Number.isInteger(closedCount) && Number.isInteger(scoredCount) &&
    scoredCount >= 0 && closedCount > scoredCount;
  if (!Number.isFinite(result)) {
    return { value: '—', tone: 'neutral', note: coverage
      ? `No R recorded for ${closedCount} closed ${closedCount === 1 ? 'trade' : 'trades'} this month.`
      : closedCount === 0 ? 'No closed trades this month.' : 'No R result this month.' };
  }
  const magnitude = number.format(Math.abs(result));
  const tone = magnitude === '0' ? 'neutral' : result > 0 ? 'positive' : 'negative';
  return {
    value: (tone === 'positive' ? '+' : tone === 'negative' ? '-' : '') + magnitude + 'R',
    tone,
    note: coverage ? `Based on ${scoredCount} of ${closedCount} closed trades. The rest have no R recorded.`
      : 'Total R from closed trades with a recorded result.',
  };
}
