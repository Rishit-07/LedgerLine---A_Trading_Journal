import test from 'node:test';
import assert from 'node:assert/strict';
import { choiceValues, MAX_CHOICES } from '../src/features/events/choice-values.js';
import { cleanFormFields } from '../../backend/src/events-core.js';

test('separate inputs retain the existing API shape, ordering and limits', () => {
  const options = ['  First  option ', '', 'Next', 'First option', '<Third>', 'a'.repeat(120), 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Overflow'];
  const api = cleanFormFields([{ type:'choice', label:'Choose', options }])[0];
  assert.equal(choiceValues(options).length, MAX_CHOICES);
  assert.deepEqual(choiceValues(options), api.options);
  assert.deepEqual(choiceValues([' ', '<Available>', ' Available ']), ['Available']);
});
