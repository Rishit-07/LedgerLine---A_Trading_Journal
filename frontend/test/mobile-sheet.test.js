import test from 'node:test';
import assert from 'node:assert/strict';
import {bindMobileSheetDismiss,isSheetDismissGesture} from '../src/pages/mobile-sheet.js';

test('only a deliberate downward swipe triggers dismissal', () => {
  const start = {clientX: 100, clientY: 100};
  assert.equal(isSheetDismissGesture(start, {clientX: 122, clientY: 164}), true);
  assert.equal(isSheetDismissGesture(start, {clientX: 102, clientY: 163}), false);
  assert.equal(isSheetDismissGesture(start, {clientX: 153, clientY: 170}), false);
  assert.equal(isSheetDismissGesture(start, {clientX: 100, clientY: 25}), false);
});

test('sheet handles ignore clicks, controls, canceled gestures and closed sheets', () => {
  const handle = new EventTarget();
  const controller = new AbortController();
  const captures = [];
  handle.setPointerCapture = id => captures.push(id);
  let open = true;
  let closed = 0;
  bindMobileSheetDismiss(handle, {
    isOpen: () => open, dismiss: () => { closed++; open = false; }, signal: controller.signal,
  });
  const fire = (type, options = {}) => {
    const event = Object.assign(new Event(type), {
      pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 100, clientY: 50, ...options,
    });
    Object.defineProperty(event, 'target', {value: {closest: () => !!options.control}});
    handle.dispatchEvent(event);
  };
  fire('pointerdown', {pointerType: 'mouse'});
  fire('pointerdown', {control:true});
  fire('pointerdown');
  fire('pointercancel');
  fire('pointerup', {clientY: 130});
  assert.equal(closed, 0);
  fire('pointerdown');
  fire('pointerup', {clientY: 130, pointerId: 2});
  assert.equal(closed, 0);
  fire('pointerup', {clientY: 130});
  assert.equal(closed, 1);
  fire('pointerdown');
  assert.deepEqual(captures, [1,1]);
  open = true;
  controller.abort();
  fire('pointerdown');
  fire('pointerup', {clientY: 130});
  assert.equal(closed, 1);
});
