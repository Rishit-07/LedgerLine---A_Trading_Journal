import { readMetaTraderReport } from './report-file.js';

export const MAX_REPORT_FILES = 5;
export const MAX_REPORT_BYTES = 1_500_000;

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
