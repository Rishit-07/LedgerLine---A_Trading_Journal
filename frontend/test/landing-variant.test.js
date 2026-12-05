import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { useEditorialLanding } from '../src/pages/landing-variant.js';

test('the editorial homepage is the default; the classic preview remains available', () => {
  assert.equal(useEditorialLanding(''), true);
  assert.equal(useEditorialLanding('?classic=1&reveal=ink'), false);
  assert.equal(useEditorialLanding('?reveal=ink'), true);
});

test('restoring classic does not make the editorial layout inaccessible', () => {
  assert.equal(useEditorialLanding('', 'classic'), false);
  assert.equal(useEditorialLanding('?classic=0', 'classic'), true);
  assert.equal(useEditorialLanding('?classic=garbage', 'classic'), false);
});
