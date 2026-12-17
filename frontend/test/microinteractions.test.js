import assert from 'node:assert/strict';
import test from 'node:test';
import { captureMotionLayout, countMetric, metricReels } from '../src/microinteractions.js';

globalThis.matchMedia = () => ({ matches: true });

test('sorting animates stable IDs immediately after their real DOM order changes', t => {
  t.mock.method(globalThis, 'matchMedia', () => ({ matches: false }));
  const animations = [];
  const row = (id, top) => ({
    id, top, isConnected:true,
    getClientRects: () => [1],
    getBoundingClientRect() { return {left:0, top:this.top}; },
    animate(frames) {
      animations.push({ id, value: frames[0].translate });
      return { finished: Promise.resolve(), cancel(){} };
    }
  });
  const a = row('a', 0), b = row('b', 42);
  let rows = [a, b];
  const parent = { querySelectorAll: () => rows };
  const animate = captureMotionLayout(parent, '.row', item => item.id);
  rows = [b, a]; b.top = 0; a.top = 42;
  animate();
  assert.deepEqual(animations, [{id:'b',value:'0px 42px'},{id:'a',value:'0px -42px'}]);
});

test('reduced motion uses the exact formatted value and avoids measuring layouts', t => {
  t.mock.method(globalThis, 'matchMedia', () => ({ matches: true }));
  const value = { textContent:'', replaceChildren(){} };
  countMetric(value, '-1,23,456.54R');
  assert.equal(value.textContent, '-1,23,456.54R');
  assert.doesNotThrow(captureMotionLayout({querySelectorAll(){throw Error('should not measure');}}, '.row', () => 0));
});

test('odometer aligns digits by place without rewriting the displayed currency or precision', () => {
  assert.deepEqual(metricReels('$−1,204.05R', '$−98.5R'), [
    '$−', { from: 0, to: 1 }, ',', { from: 0, to: 2 }, { from: 9, to: 0 },
    { from: 8, to: 4 }, '.', { from: 5, to: 0 }, { from: 0, to: 5 }, 'R',
  ]);
  assert.deepEqual(metricReels('+0.00%', '+0.00%'), ['+', '0', '.', '0', '0', '%']);
  assert.equal(metricReels('3 of 7 trades'), null);
});
