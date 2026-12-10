import test from 'node:test';
import assert from 'node:assert/strict';
import { isConstrainedConnection } from '../src/network-quality.js';

test('low data or a slow connection skips optional downloads', () => {
  assert.equal(isConstrainedConnection({ saveData: true, effectiveType: '4g' }), true);
  for (const effectiveType of ['slow-2g', '2g', '3g']) {
    assert.equal(isConstrainedConnection({ saveData: false, effectiveType }), true);
  }
});

test('fast connections and browsers without network hints keep the full experience', () => {
  assert.equal(isConstrainedConnection({ saveData: false, effectiveType: '4g' }), false);
  assert.equal(isConstrainedConnection({}), false);
  assert.equal(isConstrainedConnection(null), false);
});
