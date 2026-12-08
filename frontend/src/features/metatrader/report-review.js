// Review the report's own account and clock before authorizing a journal write.
export function validReportOffset(value) {
  return (typeof value === 'number' || (typeof value === 'string' && /^-?\d+$/.test(value))) && Number.isInteger(+value) && Math.abs(+value) <= 840 && +value % 15 === 0;
}

export function reportImportPayload(body, file, offset, confirmed) {
  if (confirmed !== true) throw new Error('Confirm these trades are yours before importing.');
  // Time zone is read by the server; send an offset only when one was set explicitly.
  const timed = validReportOffset(offset) ? { offsetMinutes: Number(offset) } : {};
  return { ...body, ...timed, confirmOwnership: true, filename: file.name };
}

function offsetLabel(offset) {
  const n = Math.abs(offset);
  return 'UTC' + (offset < 0 ? '−' : '+') + String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
}

export function reportDateInDeviceTime(at, offset, format = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })) {
  if (!at || !validReportOffset(offset) || !Number.isFinite(Date.parse(at))) return null;
  return format.format(new Date(Date.parse(at) - Number(offset) * 60_000));
}

export function makeReportReview({ el, changed }) {
  const root = el('div', undefined, 'mt-review');
  root.hidden = true;
  const list = el('div', undefined, 'mt-review-list');
  const status = el('p', undefined, 'mt-note'); status.setAttribute('role', 'status');
  const tick = el('input'); tick.type = 'checkbox';
  const label = el('label', undefined, 'mt-review-confirm');
  label.append(tick, document.createTextNode('I confirm these are my accounts and my trades.'));
  root.append(status, list, label);
  const offsets = new Map();
  let results = [];
  tick.addEventListener('change', changed);
  function reset(pending, selected) {
    tick.checked = false; offsets.clear(); results = []; list.replaceChildren();
    root.hidden = !selected; label.hidden = true;
    status.textContent = pending ? 'Checking the selected reports…' : '';
    changed();
  }
  function show(reviews) {
    // A file for an account that is connected live is refused with the reason, not saved.
    results = reviews.map(item => item.check?.blocked ? { ...item, error: item.check.blocked } : item);
    reviews = results;
    const ready = results.filter(x => !x.error);
    status.textContent = ready.length ? 'Check the account before saving.' : results.some(item => item.recoverable) ? 'No reports are ready yet. Your files are still selected.' : 'No reports are ready to import. Check the file details below.';
    label.hidden = !ready.length;
    for (const item of reviews) {
      const row = el('div', undefined, 'mt-review-row');
      row.append(el('strong', item.file.name));
      if (item.error) { row.append(el('p', item.error, 'mt-note')); list.append(row); continue; }
      const { check, time } = item;
      const login = check.account?.login;
      row.append(el('p', login && login !== 'unknown'
        ? 'Account ' + login + (check.account.company ? ' · ' + check.account.company : '')
        : 'No account number found. Check that this is your own report.', 'mt-note'));
      if (check.alreadyImported) row.append(el('p', check.alreadyImported + ' already in your journal.', 'mt-note'));
      const when = at => Number.isFinite(Date.parse(at)) ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at)) : null;
      const first = when(check.firstTradeAt), last = when(check.lastTradeAt);
      if (check.newTrades != null) row.append(el('p', check.newTrades + ' new trade' + (check.newTrades === 1 ? '' : 's') + (check.symbols?.length ? ' · ' + check.symbols.slice(0, 4).join(', ') : ''), 'mt-note'));
      if (first && last) row.append(el('p', 'In your time zone: first opened ' + first + ' · last closed ' + last, 'mt-note'));
      row.append(el('small', time?.hasEmbeddedOffset ? 'Times come from the offsets recorded in the file.' : 'Times are read from the broker clock automatically.', 'mt-note'));
      list.append(row);
    }
    changed();
  }
  const files = () => results.filter(item => !item.error).map(item => item.file);
  const canSubmit = () => {
    const ready = files();
    return tick.checked && !!ready.length;
  };
  const sampleRows = () => results.filter(item => !item.error).flatMap(item => item.check?.sampleTrades ?? []).slice(0, 5);
  return { root, reset, show, files, canSubmit, sampleRows, payload: (body, file) => reportImportPayload(body, file, null, tick.checked) };
}
