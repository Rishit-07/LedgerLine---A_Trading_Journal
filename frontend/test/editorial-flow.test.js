import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { chapterHandoff } from '../src/pages/editorial-flow.js';

test('the visual handoff holds at viewport entry, then approaches a bounded resting point', () => {
  for (const [nav, height] of [[64,768],[108,673]]) {
    const room=height-nav;
    assert.equal(chapterHandoff(height,nav,height),0);
    const early=chapterHandoff(nav+room*.9,nav,height);
    const mid=chapterHandoff(nav+room*.65,nav,height);
    assert.ok(early>0 && early<mid && early<.1);
    assert.ok(Math.abs(mid-.5)<1e-9);
    assert.equal(chapterHandoff(nav,nav,height),1);
  }
});
