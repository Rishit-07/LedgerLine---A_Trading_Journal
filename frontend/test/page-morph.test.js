import test from 'node:test';
import assert from 'node:assert/strict';
import { appPages, adminPages, publicPages } from '../src/routes.js';
import { isWorkspaceMorphRoute } from '../src/pages/page-morph.js';

test('all signed-in app and reviewer routes are eligible for page morphs', () => {
  for (const path of [...Object.keys(appPages), ...Object.keys(adminPages)]) {
    assert.equal(isWorkspaceMorphRoute(path), true, path);
    assert.equal(isWorkspaceMorphRoute(path + '/'), true, path);
  }
  assert.equal(isWorkspaceMorphRoute('/clubs/11111111-1111-1111-1111-111111111111'), true);
  for (const path of [...publicPages, '/p/shared', '/unknown']) assert.equal(isWorkspaceMorphRoute(path), false, path);
});
