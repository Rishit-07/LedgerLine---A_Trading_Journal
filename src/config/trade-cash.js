const currencyCodes = new Set(Intl.supportedValuesOf('currency'));
export const validCashCurrency = value => typeof value === 'string' && currencyCodes.has(value);
const charges = ['commission', 'swap', 'fee', 'tax'];
const formatter = new Map();

export function calendarTradeCash(broker, manual) {
  if (!broker && validCashCurrency(manual?.currency) && Number.isFinite(manual.amount))
    return {currency:manual.currency,count:1,gross:manual.amount,net:manual.amount,complete:true};

  if (!validCashCurrency(broker?.currency)) return null;
  if (Number.isFinite(broker.netProfit))
    return {currency:broker.currency,count:1,gross:Number.isFinite(broker.profit)?broker.profit:broker.netProfit,net:broker.netProfit,complete:true};
  if (!Number.isFinite(broker.profit)) return null;
  const gross = broker.profit;
  return { currency: broker.currency, count: 1, gross,
    net: Number(charges.reduce((value, key) => value + (Number.isFinite(broker[key]) ? broker[key] : 0), gross).toFixed(8)),
    complete: broker.cashComplete !== false && Number.isFinite(broker.commission) && Number.isFinite(broker.swap) };
}

export function calendarCash(groups, closedCount) {
  const byCurrency = new Map();
  for (const row of groups ?? []) {
    if (!validCashCurrency(row?.currency) || !Number.isFinite(row.gross) || !Number.isFinite(row.net) || !(row.count > 0)) continue;
    const key = row.currency + (row.complete === true ? ':net' : ':gross');
    const g = byCurrency.get(key) ?? { currency: row.currency, count: 0, gross: 0, net: 0, complete: row.complete === true };
    g.count += row.count; g.gross += row.gross; g.net += row.net; g.complete &&= row.complete === true;
    byCurrency.set(key, g);
  }
  const values = [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency) || Number(b.complete)-Number(a.complete));
  const covered = values.reduce((sum, row) => sum + row.count, 0);
  const hasMixedBasis = values.some(a=>values.some(b=>a.currency===b.currency && a.complete!==b.complete));
  const sign = values.map(row => Math.sign(Number((row.complete ? row.net : row.gross).toFixed(8))));
  const text = values.map(row => {
    if (!formatter.has(row.currency)) formatter.set(row.currency, new Intl.NumberFormat('en-US', {
      style: 'currency', currency: row.currency, currencyDisplay: row.currency === 'USD' ? 'symbol' : 'code',
    }));
    const format = formatter.get(row.currency);
    const amount = row.complete ? row.net : row.gross;
    // Avoid showing negative zero when a fractional amount rounds to zero.
    return format.format(Object.is(amount, -0) ? 0 : amount) + (hasMixedBasis ? (row.complete?' net':' before charges') : '');
  }).join(' · ') || '—';
  const note = !covered ? 'No broker cash amounts recorded. R is not converted to money.'
    : (values.some(row => !row.complete) ? 'Some charges are unavailable; those currency totals are shown before charges.' : 'After recorded charges.')
     + (covered < closedCount ? ` Cash available for ${covered} of ${closedCount} closed trades.` : '')
     + (new Set(values.map(v=>v.currency)).size > 1 ? ' Currencies are shown separately.' : '') +
     (hasMixedBasis ? ' Net and before-charge amounts are not added together.' : '');
  return { text, note, partial: covered > 0 && (covered < closedCount || values.some(row => !row.complete)),
    state: values.length === 1 && values[0].complete && covered === closedCount ? sign[0] : null };
}
