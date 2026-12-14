import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { SPONSORED_SEATS } from '../src/features/mentorship/seats.js';

const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');

test('the seat count matches the backend, the landing page and the Terms', async () => {
  const backend = await read('../../backend/src/billing-config.js');
  assert.equal(Number(/SPONSORED_SEATS = (\d+)/.exec(backend)[1]), SPONSORED_SEATS);
  assert.match(await read('../index.html'), new RegExp(`up to ${SPONSORED_SEATS} student seats`));
  assert.match(await read('../src/pages/legal-copy.js'), new RegExp(`covers up to ${SPONSORED_SEATS} students`));
});

test('no screen still tells students they need Pro to join', async () => {
  for (const f of ['../src/features/mentorship/page.js', '../src/features/mentorship/join.js']) {
    const text = await read(f);
    assert.doesNotMatch(text, /needs Pro|Requires Pro|need LedgerLine Pro|You’ll need Pro/);
  }
});
