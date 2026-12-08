import test from 'node:test';
import assert from 'node:assert/strict';
import { createViewportLoader } from '../src/components/viewport-load.js';

test('loads once near the viewport and cancels removed content', async () => {
  let see, changed, stopped = 0;
  const watching = new Set();
  const whenNearViewport = createViewportLoader({
    IntersectionObserver: class {
      constructor(callback, options) {
        see = callback;
        assert.equal(options.rootMargin, '240px 0px');
      }
      observe(node) { watching.add(node); }
      unobserve(node) { watching.delete(node); }
    },
    MutationObserver: class {
      constructor(callback) { changed = callback; }
      observe(doc, options) { assert.equal(options.childList, true); }
      disconnect() { stopped++; }
    },
  });
  const near = { isConnected:true, ownerDocument:{} };
  const removed = { isConnected:true, ownerDocument:{} };
  const loaded = [];
  whenNearViewport(near, () => loaded.push('near'));
  whenNearViewport(removed, () => loaded.push('removed'));
  await Promise.resolve();
  assert.deepEqual([...watching], [near, removed]);
  see([{target:near,isIntersecting:false}]);
  assert.deepEqual(loaded, []);
  removed.isConnected = false;
  changed();
  assert.deepEqual([...watching], [near]);
  see([{target:near,isIntersecting:true},{target:near,isIntersecting:true},{target:removed,isIntersecting:true}]);
  assert.deepEqual(loaded, ['near']);
  assert.equal(watching.size, 0);
  assert.ok(stopped);
});

test('older browsers load mounted content immediately without a visibility observer', async () => {
  let called = 0;
  const schedule = createViewportLoader({});
  const mounted = {isConnected:false};
  schedule(mounted, () => called++);
  schedule({isConnected:false}, () => called++);
  mounted.isConnected = true;
  await Promise.resolve();
  assert.equal(called, 1);
});
