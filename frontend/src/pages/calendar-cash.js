const validCurrency = value => /^[A-Z]{3}$/.test(value ?? '');
const charges = ['commission', 'swap', 'fee', 'tax'];
const formatter = new Map();

export function calendarTradeCash(broker) {
  if (!validCurrency(broker?.currency) || !Number.isFinite(broker.profit)) return null;
  const gross = broker.profit;
  return { currency: broker.currency, count: 1, gross,
    net: charges.reduce((value, key) => value + (Number.isFinite(broker[key]) ? broker[key] : 0), gross),
    complete: Number.isFinite(broker.commission) && Number.isFinite(broker.swap) };
}

export function calendarCash(groups, closedCount) {
  const byCurrency = new Map();
  for (const row of groups ?? []) {
    if (!validCurrency(row?.currency) || !Number.isFinite(row.gross) || !Number.isFinite(row.net) || !(row.count > 0)) continue;
    const g = byCurrency.get(row.currency) ?? { currency: row.currency, count: 0, gross: 0, net: 0, complete: true };
    g.count += row.count; g.gross += row.gross; g.net += row.net; g.complete &&= row.complete === true;
    byCurrency.set(row.currency, g);
  }
  const values = [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency));
  const covered = values.reduce((sum, row) => sum + row.count, 0);
  const sign = values.map(row => Math.sign(row.complete ? row.net : row.gross));
  const text = values.map(row => {
    if (!formatter.has(row.currency)) formatter.set(row.currency, new Intl.NumberFormat('en-US', {
      style: 'currency', currency: row.currency, currencyDisplay: row.currency === 'USD' ? 'symbol' : 'code',
    }));
    const format = formatter.get(row.currency);
    const amount = row.complete ? row.net : row.gross;
    // Avoid showing negative zero when a fractional amount rounds to zero.
    return format.format(Object.is(amount, -0) ? 0 : amount);
  }).join(' · ') || '—';
  const note = !covered ? 'No broker cash amounts recorded. R is not converted to money.'
    : (values.some(row => !row.complete) ? 'Some charges are unavailable; those currency totals are shown before charges.' : 'After recorded broker charges.')
     + (covered < closedCount ? ` Cash available for ${covered} of ${closedCount} closed trades.` : '')
     + (values.length > 1 ? ' Currencies are shown separately.' : '');
  return { text, note, partial: covered > 0 && (covered < closedCount || values.some(row => !row.complete)),
    state: values.length === 1 && covered === closedCount ? sign[0] : null };
}

export function populateCalendarAccounts(select, accounts) {
  if (!accounts?.length) return;
  for (const a of accounts) {
    const suffix = a.login && a.login !== 'unknown' ? ' ••' + a.login.slice(-4) : '';
    const label = a.label || a.brokerName || (suffix ? 'MetaTrader account' : 'Unidentified MetaTrader account');
    select.add(new Option(label + suffix, a.id));
  }
  select.hidden = false;
}
