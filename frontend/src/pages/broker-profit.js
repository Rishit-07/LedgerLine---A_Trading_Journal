const amount = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 8 });

export function formatBrokerAmount(value, currency) {
  if (!Number.isFinite(value)) return null;
  return /^[A-Z]{3}$/.test(currency ?? '')
    ? new Intl.NumberFormat('en-IN', { style: 'currency', currency, currencyDisplay: 'code', maximumFractionDigits: 8 }).format(value)
    : amount.format(value) + ' (currency not supplied)';
}

export function monthlyBrokerProfitText(totals = []) {
  return totals.filter(t => /^[A-Z]{3}$/.test(t.currency ?? '') && Number.isFinite(t.profit) && t.count > 0)
    .map(t => `${formatBrokerAmount(t.profit, t.currency)} (${t.count} ${t.count === 1 ? 'trade' : 'trades'})`);
}

// The private headline is cash P&L, not a balance or a conversion to USD.
export function dashboardMonthCash(totals, closedCount) {
  const valid = Array.isArray(totals) ? totals.filter(t => /^[A-Z]{3}$/.test(t?.currency ?? '') &&
    Number.isFinite(t.profit) && Number.isInteger(t.count) && t.count > 0) : [];
  const primary = valid.find(t => t.currency === 'USD') ?? valid[0];
  const label = 'This month’s broker P&L';
  if (!primary) return {
    label, value: '—', tone: 'neutral', others: '',
    note: closedCount === 0 ? 'No closed trades this month.' : 'No broker-reported cash amounts available for this month.',
  };
  const format = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: primary.currency,
    currencyDisplay: primary.currency === 'USD' ? 'symbol' : 'code',
    signDisplay: 'exceptZero',
  });
  const parts = format.formatToParts(primary.profit);
  const count = primary.count;
  const coverage = Number.isInteger(closedCount) && closedCount > count
    ? `${count} of ${closedCount} closed trades`
    : `${count} closed ${count === 1 ? 'trade' : 'trades'}`;
  return {
    label: label + ' · ' + primary.currency,
    value: parts.map(part => part.value).join(''),
    tone: parts.some(part => part.type === 'plusSign') ? 'positive'
      : parts.some(part => part.type === 'minusSign') ? 'negative' : 'neutral',
    note: `Broker-reported P&L before separate charges. Based on ${coverage}.`,
    others: monthlyBrokerProfitText(valid.filter(t => t !== primary)).join(' · '),
  };
}

export function brokerAmountRows(broker) {
  if (!broker) return [];
  return [['netProfit','Net P&L'],['profit','Reported profit before charges'],['commission','Commission'],['swap','Swap'],['fee','Fee'],['tax','Tax']]
    .map(([key, label]) => [label,formatBrokerAmount(broker[key],broker.currency)])
    .filter(([, value]) => value !== null);
}
