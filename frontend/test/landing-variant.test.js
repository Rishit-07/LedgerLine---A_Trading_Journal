import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolveLandingVariant } from '../src/pages/landing-variant.js';

test('the notebook hero on the classic page is the default', () => {
  assert.equal(resolveLandingVariant(''), 'notebook');
  assert.equal(resolveLandingVariant('?intro=0'), 'notebook');
  assert.equal(resolveLandingVariant('?classic=garbage'), 'notebook');
});

test('both complete previous designs are still available by explicit choice', () => {
  assert.equal(resolveLandingVariant('?classic=1&reveal=ink'), 'classic');
  assert.equal(resolveLandingVariant('?classic=0'), 'editorial');
});
