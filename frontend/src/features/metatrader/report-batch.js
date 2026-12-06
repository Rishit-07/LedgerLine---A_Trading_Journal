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
      const result = await submit({ action: 'import', text: await readMetaTraderReport(file), offsetMinutes });
      outcomes.push({ file, result });
    } catch (error) {
      const detail = error?.message?.trim();
      const message = error?.name === 'TimeoutError'
        ? 'The server took too long to respond. Retry this report; saved trades won’t be imported twice.'
        : detail && detail.length <= 180 && !/[<>\r\n]/.test(detail) ? detail : 'Could not import this report. Try again.';
      outcomes.push({ file, error: message });
    }
  }
  return outcomes;
}
