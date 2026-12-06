import { csvRows, parseDealCsv } from './metatrader-deal-csv.js';
/* MetaTrader (MT4 and MT5) history parsing. Pure functions, no database.
   Accepts the HTML or CSV a trader saves from the terminal (MT4: Account History > Save as Detailed Report;
   MT5: History > Report > HTML or Excel/CSV, "Positions" table). Times are the platform's server time and are stored as UTC. */

const MAX_TEXT = 1_500_000;
export const MAX_ROWS = 2000;

const entities = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const plain = (html) => html.slice(0, 1_000).replace(/<[^>]*>/g, ' ').replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, (m) => entities[m]).replace(/\s+/g, ' ').trim();

function htmlRows(text) {
  const rows = [];
  for (const chunk of text.split(/<tr[\s>]/i).slice(1)) {
    if (chunk.length > 20_000) continue;   // a real row is a few hundred characters; anything huge is not a report
    const cells = [];
    for (const [, attrs, body] of chunk.matchAll(/<t[dh]\b([^>]*)>([\s\S]*?)<\/t[dh]>/gi)) {
      const value = plain(body);
      // Some MT5 HTML exports insert a hidden empty spacer before Volume in
      // data rows only. It isn't a column; keep ordinary empty cells in place.
      if (!value) {
        const classAttr = attrs.match(/\sclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const span = attrs.match(/\scolspan\s*=\s*(?:"(\d+)"|'(\d+)'|(\d+)(?=\s|$))/i);
        if (classAttr && /(?:^|\s)hidden(?:\s|$)/i.test(classAttr[1] ?? classAttr[2] ?? classAttr[3])
          && span && Number(span[1] ?? span[2] ?? span[3]) > 1) continue;
      }
      cells.push(value);
    }
    if (cells.length) {
      rows.push(cells);
      if (rows.length > MAX_ROWS + 50) break;
    }
  }
  return rows;
}

const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
const idxAll = (head, ...names) => head.map((h, i) => (names.includes(h) ? i : -1)).filter((i) => i >= 0);

function columns(cells) {
  const head = cells.map(norm);
  const first = (...names) => idxAll(head,...names)[0];
  const times = idxAll(head, 'time'), prices = idxAll(head, 'price');
  const legacyTicket = first('ticket', 'position', 'order', 'deal');
  // Explicit position IDs, not execution IDs, match the live MT5 bridge.
  const ticket = first('position', 'positionid', 'positionticket') ?? legacyTicket ?? first('ticketid','orderid','dealid');
  const col = { ticket, legacyTicket, symbol:first('symbol','item','instrument'), type:first('type','direction','side'),
    account:first('account','accountnumber','accountlogin','login'), currency:first('currency','accountcurrency','depositcurrency'),
    volume:first('volume','size','lots','lotsize'),
    open:first('opentime','openingtime','entrytime','opendatetime','openingdatetime') ?? times[0],
    close:first('closetime','closingtime','exittime','closedatetime','closingdatetime') ?? times[1],
    openPrice:first('openprice','entryprice','openingprice') ?? prices[0],
    closePrice:first('closeprice','exitprice','closingprice') ?? prices[1],
    sl:first('sl','stoploss'), tp:first('tp','takeprofit'), commission:first('commission','commissions'),
    profit:first('profit','grossprofit','grosspl','grosspnl'), net:first('netprofit','netpl','netpnl','netprofitloss'),
    swap:first('swap','swaps'), fee:first('fee','fees'), tax:first('tax','taxes'),
    namedPosition:first('positionid', 'positionticket'), order:first('order','orderid','orderticket'),
    deal:first('deal','dealid','dealticket'), namedTicket:first('ticket','ticketid'), comment:first('comment','tradecomment') };
  return [col.ticket,col.symbol,col.type,col.volume,col.open,col.close,col.openPrice,col.closePrice,col.profit ?? col.net]
    .some(v => v === undefined) ? null : col;
}

export function number(text) {
  if (typeof text === 'number') return Number.isFinite(text) ? text : NaN;
  if (text === undefined || text === null) return NaN;
  let t = String(text).replace(/[\s ]/g, '');
  if (!t) return NaN;
  if (/^-?\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.'); else t = t.replace(/,/g, '');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

export function serverTime(text) {
  const m = String(text ?? '').trim().match(/^(\d{4})[.\-/](\d{2})[.\-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)));
  return Number.isNaN(d.getTime()) ? null : d;
}

const crypto = /^(BTC|ETH|LTC|XRP|SOL|DOGE|ADA|BNB)/i;
const currencies = new Set(Intl.supportedValuesOf('currency'));
export function brokerDetails({ currency, profit, commission, swap, fee, tax }) {
  const data = {};
  for (const [key, value] of Object.entries({ profit, commission, swap, fee, tax })) {
    if (Number.isFinite(value) && Math.abs(value) < 1e12) data[key] = value;
  }
  if (!Object.keys(data).length) return null;
  if (typeof currency === 'string' && currencies.has(currency)) data.currency = currency;
  return data;
}

/** Save valid closed positions. A missing or unusable stop leaves R unknown. */
export function toTrade({ ticket, account, symbol, type, volume, openedAt, closedAt, entry, exit, stop, target, commission, currency, profit, swap, fee, tax }) {
  const safeTicket = String(ticket ?? '').replace(/\D/g, '').slice(0, 32);
  const safeAccount = String(account ?? '').replace(/\D/g, '').slice(0, 16);
  const ref = `mt:${safeAccount || 'x'}:${safeTicket}`;
  const side = /^buy/i.test(type) ? 'long' : /^sell/i.test(type) ? 'short' : null;
  const name = String(symbol ?? '').toUpperCase().replace(/[^A-Z0-9._#-]/g, '').slice(0, 48);
  if (!safeTicket || !side) return { skip: { ref, reason: 'Not a buy or sell trade.' } };
  if (!name) return { skip: { ref, reason: 'No symbol.' } };
  if (!openedAt || !closedAt) return { skip: { ref, reason: 'Still open.' } };
  if (closedAt < openedAt) return { skip: { ref, reason: 'Close time is before open time.' } };
  if (![entry, exit].every((n) => Number.isFinite(n) && n > 0)) return { skip: { ref, reason: 'Missing prices.' } };
  const recordedStop = Number.isFinite(stop) && stop > 0 ? stop : null;
  const risk = recordedStop === null ? null : side === 'long' ? entry - recordedStop : recordedStop - entry;
  const r = risk > 0 ? (side === 'long' ? exit - entry : entry - exit) / risk : null;
  const result = Number.isFinite(r) ? Math.max(-999, Math.min(999, Math.round(r * 10000) / 10000)) : null;
  return { trade: { ref, symbol: name, market: crypto.test(name) ? 'crypto' : 'forex', side, qty: Number.isFinite(volume) && volume > 0 ? volume : null,
    entry, exit, stop: recordedStop, target: target > 0 ? target : null, fees: Number.isFinite(commission) ? Math.abs(commission) : null,
    openedAt, closedAt, result, brokerDetails: brokerDetails({ currency, commission, profit, swap, fee, tax }) } };
}

const closedSections = new Set(['positions', 'closedpositions', 'closedtrades', 'closedtransactions', 'closedhistory']);
const otherSections = new Set(['orders','deals','openpositions','opentrades','opentransactions','workingorders','pendingorders','summary','results']);
const noClosedPositions = 'No closed positions were found. Export a history report that includes closed positions, not just orders, deals or open positions.';

function reportSection(cells) {
  const values = cells.filter(Boolean);
  if (values.length !== 1) return '';
  const label = norm(values[0]);
  return closedSections.has(label) || otherSections.has(label) ? label : '';
}

function statementAmounts(rows, currency) {
  if (!currencies.has(currency)) return null;
  const values = { balance:new Set(), netProfit:new Set() };
  let section = '';
  for (const row of rows) {
    section = reportSection(row) || section;
    // Standalone key/value totals in the report footer, never the running
    // balance column in a deal row. Never reconstruct an account balance.
    const cells = row.filter(Boolean);
    const candidates = [
      ['balance','Balance:', ['deals','summary','results']],
      ['netProfit','Total Net Profit:', ['summary','results']],
    ];
    for (const [field,label,sections] of candidates) {
      if (cells[0]?.toLowerCase() !== label.toLowerCase() || !sections.includes(section)) continue;
      if (!/^[+−-]?\s*\d[\d.,\s]*$/.test(cells[1] ?? '')) continue;
      const value = number(cells[1].replace('−','-'));
      if (Number.isFinite(value) && Math.abs(value) < 1e12) values[field].add(value);
    }
  }
  const result = { currency };
  for (const [key, matches] of Object.entries(values)) if (matches.size===1) [result[key]]=matches;
  return Object.keys(result).length > 1 ? result : null;
}

/** Report times are the broker's server time. `offsetMinutes` is the server's distance from UTC (UTC+3 is 180), taken off so times are stored as real UTC. */
/** The usual MT server clock: New York time plus 7 hours, so UTC+2 in winter and UTC+3 in summer. `printed` is the clock read as if it were UTC. */
export function brokerOffset(printed) {
  const guess = new Date(printed.getTime() - 150 * 60_000);       // close enough to the real instant to pick the right US daylight-saving side
  const part = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(guess).find(p => p.type === 'timeZoneName')?.value ?? 'GMT-5';
  const hours = Number(/GMT([+-]\d+)/.exec(part)?.[1] ?? -5);
  return 420 + hours * 60;
}
/** 1 when a trade time falls in the weekend closure of the forex week (Friday 22:30 UTC to Sunday 21:00 UTC), else 0. */
const closedHours = (d) => { const day = d.getUTCDay(), m = d.getUTCHours() * 60 + d.getUTCMinutes(); return day === 6 || (day === 5 && m >= 22 * 60 + 30) || (day === 0 && m < 21 * 60) ? 1 : 0; };

/** `offsetMinutes` is a fixed server offset, or 'auto' to read the file's clock as the usual broker clock unless the weekend gap shows it is plain UTC. */
export function parseReport(text, offsetMinutes = 0, options = {}) {
  if (offsetMinutes !== 'auto') return parseWith(text, offsetMinutes, options);
  const broker = parseWith(text, brokerOffset, options);
  if (broker.error) return broker;
  const utc = parseWith(text, 0, options);
  const bad = (r) => r.trades.reduce((n, t) => n + closedHours(t.openedAt) + closedHours(t.closedAt), 0);
  const useUtc = bad(broker) > 0 && bad(utc) < bad(broker);
  return { ...(useUtc ? utc : broker), timeModel: useUtc ? 'utc' : 'broker' };
}

function parseWith(text, offsetMinutes, { includeStatement = false } = {}) {
  const shift = (d) => {
    const off = typeof offsetMinutes === 'function' ? (d ? offsetMinutes(d) : 0) : offsetMinutes;
    return d && off ? new Date(d.getTime() - off * 60_000) : d;
  };
  const body = String(text ?? '');
  if (!body.trim()) return { error: 'The file is empty.' };
  if (body.length > MAX_TEXT) return { error: 'That file is too large. Export a shorter date range.' };
  const html = /^\s*(?:<!doctype html|<html|<table|<tr[\s>])/i.test(body) || !body.includes('\n') && /<tr[\s>]/i.test(body);
  const rows = html ? htmlRows(body) : csvRows(body);
  // The account number sits near the top; read only that part, with tags removed first, so no pattern can run away on a hostile file.
  // Read early header cells, not the HTML source prefix (which may contain long CSS).
  const header = rows.slice(0, 25).find(row => /^Account:?$/i.test(row[0] ?? ''));
  const accountText = header?.slice(1).join(' ') || plain(body.slice(0, 20_000));
  const accountInfo = header ? /^\s*(\d{4,16})(?:\s*\(([A-Z]{3})(?=[,)])|\b)/.exec(accountText)
    : /\bAccount:?\s*(\d{4,16})(?:\s*\(([A-Z]{3})(?=[,)])|\b)/i.exec(accountText);
  // Check the original reference only when re-uploading a matching historical import.
  const legacyAccount = (plain(body.slice(0, 20_000)).match(/Account:?\s*(\d{4,12})/i) ?? [])[1] ?? '';
  const account = accountInfo?.[1] || legacyAccount;
  const currencyCell = rows.slice(0, 25).find(row => /^(?:Currency|Deposit currency):?$/i.test(row[0] ?? ''))?.[1];
  const currency = currencyCell || accountInfo?.[2];
  // Who the file says it belongs to. Shown to the user before saving; never trusted as proof of identity.
  const head = (re) => String(rows.slice(0, 25).find(row => re.test(row[0] ?? ''))?.slice(1).find(Boolean) ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const who = { account: account || '', currency: /^[A-Z]{3}$/.test(currency ?? '') ? currency : '', accountName: head(/^(?:Name|Client):?$/i), company: head(/^Company:?$/i) };
  if (!html) {
    const dealHistory = parseDealCsv(rows, offsetMinutes, { who, toTrade, maxRows:MAX_ROWS });
    if (dealHistory) return dealHistory;
  }
  let col = null, ignore = false, recognized = false; const trades = [], skipped = []; let seen = 0;
  for (const cells of rows) {
    const section = reportSection(cells);
    if (section) {
      // Layouts can include several tables with different meanings. Never apply
      // the previous section's closed-position column indices to these rows.
      ignore = otherSections.has(section);
      recognized = true;
      col = null;
      continue;
    }
    if (ignore) continue;
    const mapped = !col || /^(?:time|ticket|open time)$/i.test(cells[0] ?? '') ? columns(cells) : null;
    if (mapped) { col = mapped; recognized = true; continue; }
    if (!col) continue;
    if (cells.length < 8) continue;
    const type = (cells[col.type] ?? '').toLowerCase();
    if (!/^(buy|sell)$/.test(type)) continue;       // balance, credit, pending orders and totals are not trades
    if (++seen > MAX_ROWS) return { error: `That report has more than ${MAX_ROWS} trades. Export a shorter date range.` };
    const openValue = cells[col.open], closeValue = cells[col.close];
    const openedAt = shift(serverTime(openValue)), closedAt = shift(serverTime(closeValue));
    // Some CSV exports identify the account on each row, not in a preamble.
    const rowAccount = /^(\d{1,16})$/.exec(cells[col.account] ?? '')?.[1];
    const tradeAccount = rowAccount || account;
    const ticket = (cells[col.ticket] ?? '').replace(/\D/g, '');
    const out = toTrade({ ticket, account: tradeAccount, symbol: cells[col.symbol], type, volume: number(cells[col.volume]),
      openedAt, closedAt, entry: number(cells[col.openPrice]), exit: number(cells[col.closePrice]),
      stop: col.sl === undefined ? NaN : number(cells[col.sl]), target: col.tp === undefined ? NaN : number(cells[col.tp]),
      commission: number(cells[col.commission]), currency: cells[col.currency] || currency, profit: number(cells[col.profit]), swap: number(cells[col.swap]),
      fee: number(cells[col.fee]), tax: number(cells[col.tax]) });
    if (out.trade) {
      const ids = Object.fromEntries([['mt5PositionId',col.namedPosition],['orderId',col.order],['dealId',col.deal],['ticketId',col.namedTicket]]
        .flatMap(([key,index]) => /^\d{1,32}$/.test(cells[index] ?? '') ? [[key,cells[index]]] : []));
      const comment = cells[col.comment]?.slice(0,1000);
      const netProfit = number(cells[col.net]);
      const explicitNet = Number.isFinite(netProfit) && Math.abs(netProfit)<1e12;
      const rowCurrency = cells[col.currency] || currency;
      // Keep legacy MT4/HTML output stable; capture named CSV fields without
      // treating a plain ticket or a plain profit as the position or net P&L.
      if (explicitNet || !html && (Object.keys(ids).length || comment)) {
        out.trade.brokerDetails = {...out.trade.brokerDetails,
          ...(!html ? ids : {}), ...(comment && !html ? {comment} : {}),
          ...(currencies.has(rowCurrency) ? {currency:rowCurrency} : {}), ...(explicitNet ? {netProfit} : {})};
      }
      const previousTicket = (cells[col.legacyTicket] ?? '').replace(/\D/g, '').slice(0, 32);
      // Only relabel a historical report row via the existing exact-match guard
      // when the file identifies one account. Never adopt an anonymous row
      // on the strength of a per-row account column alone.
      if (account && tradeAccount === account && previousTicket && (legacyAccount === account || previousTicket === ticket)) {
        const previous = `mt:${legacyAccount || 'x'}:${previousTicket}`;
        if (previous !== out.trade.ref) out.trade.legacyReportRef = previous;
      }
      trades.push(out.trade);
    }
    else if (out.skip.reason === 'Still open.') {
      const blank = (v) => !v || /^(?:[-–—]+|0)$/.test(v);
      const invalid = (!openedAt && !blank(openValue)) || (!closedAt && !blank(closeValue));
      skipped.push({ ...out.skip, reason: invalid ? 'Opening or closing time is unreadable.' :
        !openedAt ? 'Opening time is missing.' : 'No closing time in the report.' });
    } else skipped.push(out.skip);
  }
  if (!recognized) return { error: 'This does not look like a MetaTrader history report. Save it from History (MT5) or Account History (MT4) as a report or CSV.' };
  if (!seen) return { error: noClosedPositions };
  return { trades, skipped, found: seen, who, ...(includeStatement ? { statement:statementAmounts(rows, currency) } : {}) };
}
