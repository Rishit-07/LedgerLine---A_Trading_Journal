import assert from 'node:assert/strict';
import test from 'node:test';

// The component imports its stylesheet; these tests only cover the wording and the upgrade target, which need no browser.
globalThis.document = undefined;
const {limitHeadline, upgradeTarget, showUpgradeNudge} = await import('../src/components/upgrade-nudge.js').catch(async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../src/components/upgrade-nudge.js', import.meta.url), 'utf8').replace(/^import .*$/m, '');
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
});

test('the headline says what ran out, and Mentor accounts are not offered a higher plan', () => {
  assert.equal(limitHeadline('tokens', 'free'), 'Your AI tokens are used up');
  assert.equal(limitHeadline('plan', 'free'), 'This is part of Pro');
  assert.equal(limitHeadline('limit', 'free'), 'You have used your free allowance');
  assert.equal(limitHeadline('limit', 'pro'), 'You have reached your plan limit');
  assert.equal(upgradeTarget('free').label, 'See Pro');
  assert.equal(upgradeTarget('pro').label, 'See Mentor');
  assert.equal(upgradeTarget('mentor'), null);
});

test('nothing is shown without a browser or without the server’s message', () => {
  assert.equal(showUpgradeNudge({reason: 'limit', plan: 'free', message: 'x'}), null);
});
