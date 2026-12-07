import { test } from 'node:test';
import assert from 'node:assert/strict';
import { journalDraftStore, restoreJournalFields } from '../src/pages/journal-draft.js';

const id = '22222222-aaaa-bbbb-cccc-333333333333';
function storage() {
  const map = new Map();
  return {
    getItem: key => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: key => map.delete(key),
  };
}

test('journal drafts are account-scoped, preserve retry identity and omit attachments and unlisted data', () => {
  const tab = storage();
  const a = journalDraftStore('a', tab);
  const b = journalDraftStore('b', tab);
  assert.equal(a.write(id, { symbol:'EURUSD', entry:'1.12', kept:['12','invalid'], file:'private', secret:'never' }, { uncertain:true, attachment:true }), true);
  assert.equal(b.read(), null);
  assert.deepEqual(a.read().values, { symbol:'EURUSD', entry:'1.12', kept:['12'] });
  assert.equal(a.read().id, id);
  assert.equal(a.read().uncertain, true);
  assert.equal(a.read().attachment, true);
  a.clear('some-other-id');
  assert.equal(a.read().id, id);
  a.clear(id);
  assert.equal(a.read(), null);
});

test('draft restores text and only still-present rule options', () => {
  const symbol = { value:'' };
  const checks = [{ value:'1', checked:true },{ value:'2', checked:false }];
  restoreJournalFields({
    elements:{ namedItem:name => name === 'symbol' ? symbol : null },
    querySelectorAll:() => checks,
  }, { symbol:'XAUUSD', kept:['2','3'] });
  assert.equal(symbol.value, 'XAUUSD');
  assert.deepEqual(checks.map(check => check.checked), [false,true]);
});

test('session draft expires and does not interfere with forms when storage is restricted', () => {
  const tab = storage();
  const a = journalDraftStore('a', tab, () => 123);
  a.write(id, {symbol:'SPY'});
  const later = journalDraftStore('a', tab, () => 123 + 4 * 60 * 60 * 1000);
  assert.equal(later.read(), null);
  const blocked = journalDraftStore('a', { setItem:() => { throw Error(); }, getItem:() => { throw Error(); } });
  assert.equal(blocked.read(), null);
  assert.equal(blocked.write(id, { symbol:'EURUSD' }), false);
});
