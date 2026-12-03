const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

export function dashboardMonthResult(result) {
  if (!Number.isFinite(result)) {
    return { value: '—', tone: 'neutral', note: 'No closed trades this month.' };
  }
  const magnitude = number.format(Math.abs(result));
  const tone = magnitude === '0' ? 'neutral' : result > 0 ? 'positive' : 'negative';
  return {
    value: (tone === 'positive' ? '+' : tone === 'negative' ? '-' : '') + magnitude + 'R',
    tone,
    note: 'Realized result from your closed trades.',
  };
}
