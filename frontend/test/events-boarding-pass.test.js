import test from 'node:test';
import assert from 'node:assert/strict';
const enabled = { getItem: () => 'on' };

import { pulseTicketRip, TICKET_RIP_PULSE } from '../src/features/events/boarding-pass.js';

test('boarding pass uses a single short rip pattern with a stronger final tick', () => {
  const calls = [];
  assert.equal(pulseTicketRip({ userActivation: { hasBeenActive: true }, vibrate(p) { calls.push(p); return true; } }, enabled), true);
  assert.deepEqual(calls, [TICKET_RIP_PULSE]);
  const pulses = TICKET_RIP_PULSE.filter((_, i) => i % 2 === 0);
  assert.ok(pulses.slice(0, -1).every(ms => ms < pulses.at(-1)));
  assert.ok(TICKET_RIP_PULSE.reduce((a, b) => a + b) < 400);
});
test('boarding pass skips unavailable, unactivated or denied vibration without failing', () => {
  assert.equal(pulseTicketRip({}, enabled), false);
  assert.equal(pulseTicketRip({ userActivation: { hasBeenActive: false }, vibrate: assert.fail }, enabled), false);
  assert.equal(pulseTicketRip({ vibrate() { throw new Error('not available'); } }, enabled), false);
  assert.equal(pulseTicketRip({ vibrate() { return false; } }, enabled), false);
});
