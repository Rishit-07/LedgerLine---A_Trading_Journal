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

export function brokerAmountRows(broker) {
  if (!broker) return [];
  return [['profit','Reported profit'],['commission','Commission'],['swap','Swap'],['fee','Fee'],['tax','Tax']]
    .map(([key, label]) => [label,formatBrokerAmount(broker[key],broker.currency)])
    .filter(([, value]) => value !== null);
}
