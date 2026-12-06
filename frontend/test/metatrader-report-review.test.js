import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importMetaTraderReports, reviewMetaTraderReports } from '../src/features/metatrader/report-batch.js';
import { reportDateInDeviceTime, reportImportPayload, validReportOffset, makeReportReview } from '../src/features/metatrader/report-review.js';

test('review only calls read-only endpoints; a bad report does not block a good one', async () => {
  const first = new File(['bad'], 'bad.csv'), second = new File(['good'], 'good.html');
  const calls = [];
  const reviewed = await reviewMetaTraderReports([first, second], async input => {
    calls.push(input);
    if (input.text === 'bad') throw new Error('Invalid report.');
    return input.action === 'import_check' ? { account: { login: '100000' } } : { firstTradeAt: '2026-11-30T12:00:00Z' };
  });
  assert.deepEqual(calls.map(x => x.action), ['import_check', 'import_check', 'preview']);
  assert.equal(calls.at(-1).summaryOnly, true);
  assert.equal(reviewed[0].error, 'Invalid report.');
  assert.equal(reviewed[1].file, second);
});

test('replacing the file selection stops a stale review', async () => {
  let current = true;
  const file = new File(['report'], 'report.csv');
  const actions = [];
  const results = await reviewMetaTraderReports([file, file], async x => {
    actions.push(x.action);
    current = false;
    return {};
  }, () => current);
  assert.deepEqual(actions, ['import_check']);
  assert.deepEqual(results, []);
});

test('saving requires explicit ownership and a valid offset; each file keeps its own offset', async () => {
  const first = new File(['one'], 'first.csv'), second = new File(['two'], 'second.html');
  const opts = new Map([[first, '120'], [second, '-300']]);
  assert.throws(() => reportImportPayload({}, first, 0, false), /Confirm/);
  for (const n of ['', ' ', false, null, undefined, 841, 61]) assert.equal(validReportOffset(n), false);
  assert.throws(() => reportImportPayload({}, first, '', true), /offset/);
  const sent = [];
  const results = await importMetaTraderReports([first, second], null, async (body, file) => {
    sent.push(reportImportPayload(body, file, opts.get(file), true));
    return { imported: 1 };
  });
  assert.equal(results.length, 2);
  assert.deepEqual(sent, [
    { action: 'import', text: 'one', offsetMinutes: 120, confirmOwnership: true, filename: 'first.csv' },
    { action: 'import', text: 'two', offsetMinutes: -300, confirmOwnership: true, filename: 'second.html' },
  ]);
});

test('offset preview subtracts the report offset once and can cross midnight', () => {
  const fmt = { format: value => value.toISOString() };
  assert.equal(reportDateInDeviceTime('2026-11-30T00:15:00Z', '120', fmt), '2026-11-29T22:15:00.000Z');
  assert.equal(reportDateInDeviceTime('2026-11-30T00:15:00Z', '', fmt), null);
});

test('review uses a known offset but waits for confirmation and resets when files change', t => {
  class Element {
    children = []; handlers = {}; value = ''; checked = false;
    constructor(tag) { this.tag = tag; }
    append(...parts) { this.children.push(...parts); }
    replaceChildren() { this.children = []; }
    addEventListener(type, fn) { this.handlers[type] = fn; }
    setAttribute() {}
  }
  const old = { document: globalThis.document, Option: globalThis.Option };
  globalThis.document = { createTextNode: text => text };
  globalThis.Option = class { constructor(text, value) { Object.assign(this, { text, value }); } };
  t.after(() => { globalThis.document = old.document; globalThis.Option = old.Option; });
  const review = makeReportReview({ el: tag => new Element(tag), changed() {} });
  const file = new File(['report'], 'report.csv');
  review.reset(true, true);
  review.show([{ file, check: { suggestedOffsetMinutes: 120 }, time: {} }]);
  const tick = review.root.children[2].children[0];
  assert.equal(review.canSubmit(), false);
  tick.checked = true;
  assert.equal(review.canSubmit(), true);
  assert.equal(review.payload({}, file).offsetMinutes, 120);
  review.reset(true, true);
  review.show([{ file, check: {}, time: {} }]);
  tick.checked = true;
  assert.equal(review.canSubmit(), false);
  const picker = review.root.children[1].children[0].children[2].children[1];
  picker.value = '-300';
  picker.handlers.change();
  assert.equal(review.payload({}, file).offsetMinutes, -300);
});
