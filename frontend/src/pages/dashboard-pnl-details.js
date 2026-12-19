import { brokerAmountRows, formatBrokerAmount } from './broker-profit.js';
import { calendarCash } from './calendar-cash.js';
import { dashboardJournalResult, dashboardReportNet } from './dashboard-report-net.js';

const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const dayFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const rFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const storedDay = (day) => isoDay.test(day ?? '') && Number.isFinite(Date.parse(day));

function journalPeriod(day, timezone) {
  if (!storedDay(day)) return 'This calendar month';
  const [year, month] = day.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  return dayFormat.format(first) + ' to ' + dayFormat.format(last) + (timezone ? ' · ' + timezone : '');
}

export function dashboardPnlDetails(data) {
  if (!Array.isArray(data.monthlyPnlRows)) return null;
  const journal = dashboardJournalResult(data);
  const statement = dashboardReportNet(data.latestStatementNet);
  const rows = [...data.monthlyPnlRows].sort((a, b) => String(b.closedDay).localeCompare(String(a.closedDay)));
  const importedAt = data.latestStatementNet?.importedAt;
  const importedDay = typeof importedAt === 'string' ? importedAt.slice(0, 10) : '';
  const totals = new Map();
  for (const { cash } of rows) {
    if (!cash) continue;
    const key = cash.currency + (cash.complete ? ':net' : ':gross');
    const group = totals.get(key) ?? { ...cash, count: 0, net: 0, gross: 0 };
    group.count += cash.count;
    group.net += cash.net;
    group.gross += cash.gross;
    totals.set(key, group);
  }
  return {
    period: journalPeriod(data.day, data.streakTimezone), journal, statement,
    statementImport: storedDay(importedDay) ? dayFormat.format(new Date(importedDay)) : '',
    totals: [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency) || Number(b.complete) - Number(a.complete))
      .map(group => ({
        currency: group.currency, basis: group.complete ? 'net' : 'before charges', count: group.count,
        value: calendarCash([group], group.count).text,
      })),
    rows: rows.map(({ symbol, closedDay, result, cash, charges, manual }) => ({
      symbol: symbol || 'Trade',
      date: storedDay(closedDay) ? dayFormat.format(new Date(closedDay)) : '',
      money: cash ? formatBrokerAmount(cash.complete ? cash.net : cash.gross, cash.currency)
        : Number.isFinite(result) ? rFormat.format(result) + 'R' : 'Not recorded',
      basis: cash ? (manual ? 'Manually recorded net' : cash.complete ? 'Net' : 'Before charges · charges incomplete')
        : Number.isFinite(result) ? 'Cash not recorded · R only' : 'Cash and R not recorded',
      charges: cash && !manual ? brokerAmountRows({ ...charges, currency: cash.currency })
        .map(([label, value]) => label + ': ' + value).join(' · ') : '',
    })),
  };
}

const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};

function paint(body, model) {
  body.replaceChildren();
  if (!model) return;
  if (model.statement) {
    const report = el('section');
    report.append(el('h3', 'Last imported broker report'), el('p', model.statement.value),
      el('p', 'This is the net amount printed on the report. It covers the full statement period, not the journal month below.', 'dash-muted'),
      el('p', 'Report dates aren’t stored in this dashboard snapshot.' +
        (model.statementImport ? ' Imported ' + model.statementImport + ' (UTC).' : ''), 'dash-pnl-range'));
    body.append(report);
  }
  const section = el('section');
  section.append(el('h3', 'This month’s journal'), el('p', model.period, 'dash-pnl-range'),
    el('p', 'Includes trades by close date. Open trades and duplicate copies marked as not counted are excluded.', 'dash-muted'),
    el('p', model.journal.note, 'dash-muted'));
  if (model.totals.length) {
    const list = el('ul');
    for (const group of model.totals) {
      const count = group.count + ' ' + (group.count === 1 ? 'trade' : 'trades');
      list.append(el('li', group.value + ' · ' + group.basis + ' · ' + count));
    }
    section.append(list);
  } else if (model.journal.value !== '—') {
    section.append(el('p', model.journal.value));
  }

  if (!model.rows.length) section.append(el('p', 'No closed trades this month.'));
  else {
    const list = el('ul', '', 'dash-pnl-trades');
    const status = el('p', '', 'dash-pnl-range');
    status.setAttribute('role', 'status');
    const more = el('button', 'Show more trades', 'btn btn-secondary');
    more.type = 'button';
    more.dataset.pnlMore = '';
    let shown = 0;
    function addRows(fromClick = false) {
      const next = Math.min(shown + 15, model.rows.length);
      for (const row of model.rows.slice(shown, next)) {
        const li = el('li');
        li.append(el('strong', row.symbol), el('span', row.money, 'dash-pnl-amount'),
          el('small', [row.date, row.basis, row.charges].filter(Boolean).join(' · ')));
        list.append(li);
      }
      shown = next;
      status.textContent = 'Showing ' + shown + ' of ' + model.rows.length + ' closed trades';
      if (shown === model.rows.length) {
        if (fromClick) { status.tabIndex = -1; status.focus(); }
        more.hidden = true;
      }
    }
    more.addEventListener('click', () => addRows(true));
    section.append(el('h3', 'Closed trades'), list, status, more);
    addRows();
  }
  const history = el('a', 'Open Trade history', 'btn btn-secondary');
  history.href = '/history';
  section.append(history);
  body.append(section);
}

export function bindDashboardPnlDetails(page, readData, signal) {
  const trigger = page.querySelector('[data-pnl-open]');
  const dialog = page.querySelector('[data-pnl-dialog]');
  const body = page.querySelector('[data-pnl-body]');
  function refresh() {
    trigger.hidden = !Array.isArray(readData().monthlyPnlRows);
    if (dialog.open) paint(body, dashboardPnlDetails(readData()));
  }
  trigger.addEventListener('click', () => {
    const model = dashboardPnlDetails(readData());
    if (!model || dialog.open) return;
    paint(body, model);
    dialog.showModal();
  });
  dialog.addEventListener('close', () => { if (page.isConnected && !signal?.aborted) trigger.focus(); });
  signal?.addEventListener('abort', () => { if (dialog.open) dialog.close(); }, { once: true });
  return refresh;
}
