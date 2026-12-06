// Review the report's own account and clock before authorizing a journal write.
export function validReportOffset(value) {
  return (typeof value === 'number' || (typeof value === 'string' && /^-?\d+$/.test(value))) && Number.isInteger(+value) && Math.abs(+value) <= 840 && +value % 15 === 0;
}

export function reportImportPayload(body, file, offset, confirmed) {
  if (confirmed !== true) throw new Error('Confirm these trades are yours before importing.');
  if (!validReportOffset(offset)) throw new Error('Choose the time offset used in this report.');
  return { ...body, offsetMinutes: Number(offset), confirmOwnership: true, filename: file.name };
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
    results = reviews;
    const ready = results.filter(x => !x.error);
    status.textContent = ready.length ? 'Review the account and report times before saving.' : 'No reports are ready to import. Remove failed files or select them again to retry.';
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
      const picker = el('select');
      picker.append(new Option('Choose an offset', ''));
      for (let n = -840; n <= 840; n += 15) picker.append(new Option(offsetLabel(n), String(n)));
      const suggested = check.suggestedOffsetMinutes;
      picker.value = time.hasEmbeddedOffset ? '0' : validReportOffset(suggested) ? String(suggested) : '';
      const control = el('label', undefined, 'mt-review-offset');
      control.append(document.createTextNode('Report server offset'), picker);
      const date = el('p', undefined, 'mt-note'); date.setAttribute('aria-live', 'polite');
      function apply() {
        offsets.set(item.file, picker.value);
        const first = reportDateInDeviceTime(time.firstTradeAt, picker.value);
        const last = reportDateInDeviceTime(time.lastTradeAt, picker.value);
        date.textContent = first && last ? 'On this device: first opened ' + first + ' · last closed ' + last : 'Use the offset from your broker, not your device time zone.';
        changed();
      }
      picker.addEventListener('change', apply);
      if (!time.hasEmbeddedOffset) row.append(control);
      else row.append(el('small','Using the time offsets recorded in the CSV.','mt-note'));
      row.append(date);
      list.append(row);
      apply();
    }
    changed();
  }
  const files = () => results.filter(item => !item.error).map(item => item.file);
  const canSubmit = () => {
    const ready = files();
    return tick.checked && !!ready.length && ready.every(file => validReportOffset(offsets.get(file)));
  };
  return { root, reset, show, files, canSubmit, payload: (body, file) => reportImportPayload(body, file, offsets.get(file), tick.checked) };
}
