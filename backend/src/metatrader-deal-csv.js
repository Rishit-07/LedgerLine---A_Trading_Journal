// MT5 deal history is an execution ledger. Only a fully reconciled position
// turns into a journal trade; order IDs are metadata, never a grouping key.
const key = s => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
const id = (s, max = 32) => typeof s === 'string' && s.length <= max && /^\d+$/.test(s) && /[1-9]/.test(s) ? s.replace(/^0+/, '') : '';
const columns = {
  time:['time','timemsc','dealtime','executiontime','timestamp'], deal:['deal','dealid','dealticket','ticket','ticketid'],
  position:['position','positionid','positionticket'], order:['order','orderid','orderticket'],
  type:['type','tradetype','dealtype','side','buysell'], direction:['direction','entry','dealentry','entrytype','entryexit'],
  symbol:['symbol','item','instrument'], volume:['volume','lots','lotsize','size'], price:['price','dealprice','executionprice'],
  stop:['sl','stoploss'], target:['tp','takeprofit'], profit:['profit','grossprofit','grosspl','grosspnl'],
  commission:['commission','commissions'], swap:['swap','swaps'], fee:['fee','fees'], tax:['tax','taxes'],
  net:['netprofit','netpl','netpnl','netprofitloss'], comment:['comment','tradecomment'],
  account:['account','accountid','accountnumber','accountlogin','login'], currency:['currency','accountcurrency','depositcurrency'],
};

function split(text, delimiter) {
  let cells = [], cell = '', quoted = false, closedQuote = false;
  const rows = [];
  const field = () => { cells.push(cell.trim()); cell = ''; closedQuote = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i+1] === '"') { cell += '"'; i++; }
      else if (c === '"') { quoted = false; closedQuote = true; }
      else cell += c;
    } else if (c === '"' && !cell.trim() && !closedQuote) {
      cell = ''; quoted = true;
    } else if (c === delimiter || c === '\n' || c === '\r') {
      field();
      if (c !== delimiter) {
        if (c === '\r' && text[i+1] === '\n') i++;
        if (cells.some(Boolean)) rows.push(cells);
        cells = [];
      }
    } else if (closedQuote && c.trim()) return null;
    else cell += c;
  }
  if (quoted) return null;
  field();
  if (cells.some(Boolean)) rows.push(cells);
  return rows;
}

export function csvRows(text) {
  // Detect by a recognizable tabular header, not commas in comments or prices.
  const score = rows => Math.max(0, ...(rows ?? []).slice(0, 80).map(row => {
    const found = new Set(row.map(key));
    return ['type','symbol','profit','volume','time','deal','position','direction'].reduce((n, k) =>
      n + Number(columns[k].some(alias => found.has(alias))), 0);
  }));
  const parsed = [',',';','\t'].map(d => split(text.replace(/^\uFEFF/, ''), d))
    .filter(Boolean).map(rows => [score(rows), rows]);
  return parsed.sort((a,b) => b[0]-a[0])[0]?.[1] ?? [];
}

function header(row) {
  const keys = row.map(key);
  const col = Object.fromEntries(Object.entries(columns).map(([k, aliases]) => [
    k, aliases.map(alias => keys.indexOf(alias)).find(i => i >= 0) ?? -1
  ]));
  if (col.time < 0 || col.symbol < 0 || col.type < 0 || col.direction < 0) return null;
  return col;
}

export function dealTime(text, offset) {
  const m = /^(\d{4})[./-](\d{2})[./-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(text ?? '');
  if (!m) return null;
  const [, year, month, day, h, min, s = '0', ms = '', zone] = m;
  if (+year < 1970 || +h > 23 || +min > 59 || +s > 59) return null;
  const d = new Date(Date.UTC(+year, +month-1, +day, +h, +min, +s, +ms.padEnd(3, '0')));
  if (d.getUTCDate() !== +day || d.getUTCMonth()+1 !== +month) return null;
  if (zone) {
    const raw = zone.slice(1).replace(':','');
    const mins = +raw.slice(0,2)*60 + +raw.slice(2);
    if (+raw.slice(2) > 59 || mins > 840) return null;
    offset = zone.toUpperCase() === 'Z' ? 0 : (zone[0] === '-' ? -1 : 1) * mins;
  }
  const minutes = typeof offset === 'function' ? offset(d) : offset;
  return new Date(d.getTime() - minutes * 60_000);
}

// A bounded decimal sum avoids turning a break-even trade into a tiny win/loss.
const amountSum = values => Number(values.reduce((n, value) => n + decimalUnits(value), 0n)) / 1e8;
function decimalUnits(value) {
  const [whole, fraction] = Math.abs(value).toFixed(8).split('.');
  return (BigInt(whole) * 100000000n + BigInt(fraction)) * (value < 0 ? -1n : 1n);
}
function cashNumber(input) {
  if (typeof input !== 'string' || !input.trim()) return NaN;
  let s = input.replace(/[\s\u00a0]/g, '').replace('−','-');
  // Two separators unambiguously distinguish grouped thousands from decimals.
  if (s.includes(',') && s.includes('.')) {
    if (/^[+-]?\d{1,3}(?:,\d{3})+\.\d+$/.test(s)) s = s.replaceAll(',', '');
    else if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(s)) s = s.replaceAll('.', '').replace(',', '.');
    else return NaN;
  } else if (s.includes(',')) s = s.replace(',', '.');
  return /^[+-]?\d+(?:\.\d+)?$/.test(s) && Math.abs(Number(s)) < 1e12 ? Number(s) : NaN;
}
const knownCurrency = new Set(Intl.supportedValuesOf('currency'));
const roundPrice = n => Number(n.toFixed(8));
const tradeKind = s => key(s).replace(/^dealtype/, '');
const direction = s => key(s).replace(/^dealentry/, '');

export function parseDealCsv(rows, offset, { who, toTrade, maxRows }) {
  // A CSV with a Positions table still uses the existing positions parser.
  let section = '', col, start = -1;
  for (let i=0; i<rows.length; i++) {
    const r = rows[i];
    if (r.filter(Boolean).length === 1) section = key(r.find(Boolean));
    if (/^(?:positions|closedpositions|closedtrades|closedtransactions)$/.test(section)) return null;
    const found = header(r);
    if (found && !['orders','openpositions','workingorders'].includes(section)) { col = found; start = i+1; break; }
  }
  if (!col) return null;
  if (['deal','position','price','volume'].some(k => col[k] < 0))
    return {error:'This MT5 deal CSV needs Deal ID, Position ID, Volume and Price. Export full deal history with those columns, or import the MT5 Positions report instead.'};

  const positions = new Map(), seen = new Map(), skipped = [], unassigned = new Map();
  let found = 0;
  const clockModes = new Set();
  for (let i=start; i<rows.length; i++) {
    const row = rows[i], get = k => row[col[k]] ?? '';
    if (row.filter(Boolean).length === 1 && /^(?:orders|positions|openpositions|summary|results|workingorders)$/.test(key(row.find(Boolean)))) break;
    const type = tradeKind(get('type'));
    if (type !== 'buy' && type !== 'sell' && !['buycanceled','sellcanceled'].includes(type)) continue;
    if (++found > maxRows) return {error:`This CSV has more than ${maxRows} deals. Export a shorter range with the full history of each position.`};
    const account = get('account') ? id(get('account'),16) : id(who.account,16);
    const position = id(get('position')), deal = id(get('deal'));
    if (!account || !position) {
      // Do not allow a partly identified file to turn a subset into a false close.
      return {error:'Every buy or sell deal needs its MT5 account number and Position ID. Include the Account/Login column or account header and export the full history.'};
    }
    const ref = `mt:${account}:${position}`;
    const group = positions.get(ref) ?? { account, position, ref, deals: [], error:'' };
    positions.set(ref, group);
    const reject = reason => { group.error ||= reason; };
    if (!deal) { reject('A deal is missing its ID.'); continue; }
    const dedup = account + ':' + deal;
    const fingerprint = JSON.stringify(row);
    if (seen.has(dedup)) {
      const previous = seen.get(dedup);
      if (previous.fingerprint !== fingerprint || previous.group !== group) {
        reject('The same deal ID has conflicting values.');
        previous.group.error ||= 'The same deal ID has conflicting values.';
      }
      continue;
    }
    seen.set(dedup,{fingerprint,group});
    const dir = direction(get('direction'));
    if (!['buy','sell'].includes(type) || !['in','out','outby'].includes(dir)) {
      reject('This position contains a reversal, canceled or unrecognized deal. Import its Positions report instead.');
      continue;
    }
    const at = dealTime(get('time'),offset);
    if (at) clockModes.add(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(get('time')));
    const symbol = get('symbol').toUpperCase();
    const price = cashNumber(get('price')), volume = cashNumber(get('volume'));
    if (!at || !/^[A-Z0-9._#-]{1,48}$/.test(symbol) || price <= 0 || volume < 1e-8 || !Number.isFinite(price) || !Number.isFinite(volume)) {
      reject('A deal has an unreadable time, symbol, price or lot size.'); continue;
    }
    const currency = (get('currency') || (id(who.account,16) === account ? who.currency : '')).toUpperCase();
    if (currency && !knownCurrency.has(currency)) { reject('The position has an invalid account currency.'); continue; }
    const amounts = Object.fromEntries(['profit','commission','swap','fee','tax','net'].map(k => [k, cashNumber(get(k))]));
    group.deals.push({deal,order:id(get('order')) || null,type,dir,at,symbol,price,volume,stop:cashNumber(get('stop')),
      target:cashNumber(get('target')),comment:get('comment').slice(0,1000),currency,...amounts});
    if (currency) {
      const currencies = unassigned.get(account) ?? new Set();
      currencies.add(currency); unassigned.set(account,currencies);
    }
  }

  if (!found) return {error:'No buy or sell executions were found in the MT5 deal CSV.'};
  if (clockModes.size > 1) return {error:'This CSV mixes timestamps with and without a UTC offset. Export them in one consistent format.'};
  const trades = [];
  for (const group of positions.values()) {
    const {deals,ref,account,position} = group;
    const skip = reason => skipped.push({ref, reason});
    if (group.error) { skip(group.error); continue; }
    deals.sort((a,b) => a.at-b.at || (BigInt(a.deal)<BigInt(b.deal) ? -1 : 1));
    const first = deals[0], last = deals.at(-1);
    if (!first || first.dir !== 'in') { skip('The position’s opening deals are missing. Export a longer date range.'); continue; }
    const currencies = unassigned.get(account);
    if (currencies?.size > 1) { skip('This MT5 account has conflicting currencies in the file.'); continue; }
    let open = 0n, total = 0n, entryValue = 0, exitValue = 0, broken = false;
    for (let i=0; i<deals.length; i++) {
      const d = deals[i], lots = decimalUnits(d.volume);
      if (d.symbol !== first.symbol || (d.dir === 'in') !== (d.type === first.type) || (i && open === 0n)) {
        broken = true; break;
      }
      if (d.dir === 'in') { open += lots; total += lots; entryValue += d.price*d.volume; }
      else { open -= lots; exitValue += d.price*d.volume; }
      if (open < 0n) { broken = true; break; }
    }
    if (broken) { skip('The position’s execution history could not be reconciled.'); continue; }
    if (open !== 0n) { skip('The position is still open or its final closing deal is missing.'); continue; }
    const volume = Number(total)/1e8;
    const sum = (k, required=deals) => required.every(d => Number.isFinite(d[k])) && required.length
      ? amountSum(deals.filter(d => Number.isFinite(d[k])).map(d => d[k])) : NaN;
    // MT5 gross and swap are realized on exits. Commission and fees can be
    // charged on either side; missing required charges do not become zero.
    const closes = deals.filter(d => d.dir !== 'in');
    const profit = sum('profit',closes), commission = sum('commission'), swap = sum('swap',closes);
    const fee = sum('fee'), tax = sum('tax'), net = sum('net');
    const currency = [...(currencies ?? [])][0];
    const entry = roundPrice(entryValue/volume), exit = roundPrice(exitValue/volume);
    const out = toTrade({ticket:position, account, symbol:first.symbol, type:first.type, volume, openedAt:first.at,
      closedAt:last.at, entry, exit, stop:first.stop, target:first.target, currency, profit, commission, swap, fee, tax});
    if (!out.trade) { skip(out.skip.reason); continue; }
    if (!deals.filter(d => d.dir === 'in').every(d => d.stop === first.stop)) out.trade.result = null;
    const cashComplete = [profit,commission,swap,...(col.fee>=0?[fee]:[]),...(col.tax>=0?[tax]:[])].every(Number.isFinite);
    const recordedNet = Number.isFinite(net) ? net : cashComplete
      ? amountSum([profit,commission,swap,fee,tax].filter(Number.isFinite)) : NaN;
    out.trade.brokerDetails = {...out.trade.brokerDetails, ...(currency ? {currency} : {}),
      ...(Number.isFinite(recordedNet) && Math.abs(recordedNet)<1e12 ? {netProfit:recordedNet} : {}), cashComplete,
      mt5PositionId:position,
      mt5Deals:deals.map(d => ({dealId:d.deal,orderId:d.order,direction:d.dir,side:d.type,
        time:d.at.toISOString(),volume:d.volume,price:d.price,
        ...Object.fromEntries(['profit','commission','swap','fee','tax','net','stop','target'].filter(k => Number.isFinite(d[k])).map(k => [k,d[k]])),
        ...(d.comment ? {comment:d.comment} : {})}))};
    trades.push(out.trade);
  }
  const accounts = [...new Set([...positions.values()].map(g => g.account))];
  if (accounts.length !== 1) return {error:'This CSV contains more than one MT5 account. Export one account per file so its currency and broker time are applied correctly.'};
  const [account] = accounts;
  const currency = unassigned.get(account)?.size === 1 ? [...unassigned.get(account)][0] : '';
  return {trades,skipped,found:positions.size,dealCsv:true,hasEmbeddedOffset:clockModes.has(true),who:{...who,account,currency}};
}
