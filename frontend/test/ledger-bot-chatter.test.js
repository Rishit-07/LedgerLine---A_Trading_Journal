import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatter, nextChatterIndex } from '../src/features/ledger-bot/chatter.js';

test('chatter is varied, brief, and includes a coffee line, trading facts, and process prompts', () => {
  assert.ok(chatter.length >= 12);
  assert.equal(new Set(chatter).size, chatter.length);
  assert.ok(chatter.every((line) => line.length <= 125 && !/\u2014/.test(line)));
  assert.ok(chatter.some((line) => /coffee/i.test(line)));
  assert.ok(chatter.some((line) => /limit order/i.test(line)));
  assert.ok(chatter.some((line) => /write it down/i.test(line)));
});

test('every other line remains selectable without repeating the last shown line', () => {
  for (let previous = 0; previous < chatter.length; previous++) {
    const picks = new Set(Array.from({ length: chatter.length - 1 }, (_, i) =>
      nextChatterIndex(previous, () => (i + .5) / (chatter.length - 1))));
    assert.equal(picks.size, chatter.length - 1);
    assert.ok(!picks.has(previous));
    for (const i of picks) assert.ok(chatter[i]);
  }
});

test('first or invalid saved pick does not exclude a line', () => {
  for (const previous of [undefined, -1, NaN, '1', chatter.length]) {
    assert.equal(nextChatterIndex(previous, () => 0), 0);
    assert.equal(nextChatterIndex(previous, () => .9999), chatter.length - 1);
  }
});
