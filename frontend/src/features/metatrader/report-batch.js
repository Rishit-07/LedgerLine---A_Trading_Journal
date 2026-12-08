import { readMetaTraderReport } from './report-file.js';

export const MAX_REPORT_FILES = 5;
export const MAX_REPORT_BYTES = 1_500_000;

export function reportBatchSummary({ imported, duplicates, skippedCount, limited, failed, enriched }) {
  const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
  const summary = [];
  if (imported) summary.push(count(imported, 'trade') + ' added to your journal.');
  if (duplicates) summary.push(count(duplicates, 'trade') + ' already in your journal.');
  if (enriched) summary.push('Added broker details to ' + count(enriched, 'saved trade') + '.');
  if (skippedCount) summary.push(count(skippedCount, 'row') + ' could not be imported. See the reasons below.');
  if (limited) summary.push(count(limited, 'trade') + ' over your monthly limit.');
  if (failed) summary.push(count(failed, 'report') + ' didn’t finish. Retry the selected files.');
  return {
    message: summary.join(' ') || 'No closed trades were found.',
    status: imported ? 'Import complete' : enriched ? 'Broker details updated' : failed ? 'Import needs attention' :
      skippedCount || limited ? 'Review import results' : duplicates ? 'Journal already up to date' : 'No closed trades found',
  };
}

export function reportRecoveryHint(reasons) {
  return reasons.some(({ reason }) => /time|missing prices/i.test(reason))
    ? 'If any missing trades were closed, export a fresh history report with a date range that includes them (MT5: Positions; MT4: Account History). Saved trades won’t be imported twice.'
    : '';
}

export async function importMetaTraderReports(files, offsetMinutes, submit, onStart = () => {}) {
  const outcomes = [];
  for (const [index, file] of files.entries()) {
    onStart(index + 1, files.length);
    try {
      if (!file.size) throw new Error('This report is empty.');
      if (file.size > MAX_REPORT_BYTES) throw new Error('This report is over 1.5 MB. Export a shorter date range.');
      // The server already imports one report atomically. Keep those requests
      // sequential so counts and the existing per-account limits remain accurate.
      // No offsetMinutes means the server reads the report's clock itself.
      const body = { action: 'import', text: await readMetaTraderReport(file) };
      if (Number.isFinite(offsetMinutes)) body.offsetMinutes = offsetMinutes;
      const result = await submit(body, file);
      outcomes.push({ file, result });
    } catch (error) {
      const detail = error?.message?.trim();
      const message = error?.reason === 'offline'
        ? error.attemptedWrite
          ? 'Connection lost before import could be confirmed. Reconnect and retry this report; saved trades won’t be imported twice.'
          : 'You’re offline. Reconnect and retry this report.'
        : error?.name === 'TimeoutError'
        ? 'The server took too long to respond. Retry this report; saved trades won’t be imported twice.'
        : detail && detail.length <= 180 && !/[<>\r\n]/.test(detail) ? detail : 'Could not import this report. Try again.';
      outcomes.push({ file, error: message });
    }
  }
  return outcomes;
}

export async function reviewMetaTraderReports(files, request, current = () => true) {
  const results = [];
  for (const file of files) {
    if (!current()) break;
    try {
      if (!file.size || file.size > MAX_REPORT_BYTES) throw new Error('Choose a report under 1.5 MB that is not empty.');
      const text = await readMetaTraderReport(file);
      const check = await request({ action: 'import_check', text, includeSample: true });
      if (!current()) break;
      const time = await request({ action: 'preview', text, summaryOnly: true });
      results.push({ file, check, time });
    } catch (error) {
      const detail = error?.message?.trim();
      const recoverable = error?.reason === 'offline' || error?.name === 'TimeoutError' || error instanceof TypeError || error?.status >= 500;
      results.push({ file, recoverable, error: error?.reason === 'offline'
        ? 'You’re offline. This report stays selected. Reconnect and check it again.'
        : detail && detail.length <= 180 && !/[<>\r\n]/.test(detail) ? detail : 'Could not check this report. Try again.' });
    }
  }
  return results;
}
