import assert from 'node:assert/strict';
import test from 'node:test';
import { bindPointerHold } from '../src/pages/hold-confirm.js';

const pointer = (type, props) => Object.assign(new Event(type), {
  pointerId: 1, button: 0, isPrimary: true, clientX: 10, clientY: 10, ...props,
});

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { hidden: false });
  Object.assign(globalThis, { window, document });
  const button = Object.assign(new EventTarget(), {
    disabled: false, isConnected: true,
    getBoundingClientRect: () => ({ left: 0, right: 40, top: 0, bottom: 20 }),
  });
  const abort = new AbortController();
  const calls = [];
  bindPointerHold(button, {
    duration: 850, signal: abort.signal, start: () => calls.push('start'),
    reset: () => calls.push('reset'), commit: () => calls.push('commit'),
  });
  return { button, window, document, abort, calls, tick: ms => t.mock.timers.tick(ms) };
}

test('a full pointer hold commits once; native keyboard activation is left alone', t => {
  const { button, window, calls, tick } = setup(t);
  button.dispatchEvent(pointer('pointerdown'));
  tick(849);
  assert.deepEqual(calls, ['start']);
  tick(1);
  window.dispatchEvent(pointer('pointerup'));
  assert.deepEqual(calls, ['start', 'reset', 'commit']);
  const click = detail => Object.assign(new Event('click', { cancelable: true }), { detail });
  assert.equal(button.dispatchEvent(click(1)), false);
  assert.equal(button.dispatchEvent(click(0)), true);
});

test('release, scrolling away, loss of visibility, and navigation cancel a pending hold', t => {
  const { button, window, document, abort, calls, tick } = setup(t);
  const cancellations = [
    () => window.dispatchEvent(pointer('pointerup')),
    () => button.dispatchEvent(pointer('pointermove', { clientX: 45 })),
    () => { document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); },
    () => abort.abort(),
  ];
  for (const cancel of cancellations) {
    document.hidden = false;
    button.dispatchEvent(pointer('pointerdown'));
    tick(180);
    cancel();
    tick(900);
  }
  assert.deepEqual(calls, Array.from({ length: cancellations.length }, () => ['start', 'reset']).flat());
});

test('a control that becomes disabled during a hold does not submit', t => {
  const { button, calls, tick } = setup(t);
  button.dispatchEvent(pointer('pointerdown'));
  button.disabled = true;
  tick(850);
  assert.deepEqual(calls, ['start', 'reset']);
});
