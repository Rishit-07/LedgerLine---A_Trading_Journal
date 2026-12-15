import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { cameraFailure, parseTicket } from '../src/features/events/scanner.js';

test('the SPA deployment lets the same origin request camera, without granting any cross-origin access', async () => {
  const code = await readFile(new URL('../scripts/write-headers.mjs', import.meta.url), 'utf8');
  assert.match(code, /Permissions-Policy: camera=\(self\), microphone=\(self\), geolocation=\(self\), payment=\(\)/);
  assert.doesNotMatch(code, /Permissions-Policy:[^\n]*camera=\(\)/);
});

test('check-in shows a path forward for policy, permission, browser and hardware failures', () => {
  assert.match(cameraFailure(null, { secure: false }), /HTTPS.*ticket code/);
  assert.match(cameraFailure(null, { permitted: false }), /page blocks.*ticket code/);
  assert.match(cameraFailure(null, { supported: false }), /browser.*ticket code/);
  assert.match(cameraFailure({ name: 'NotAllowedError' }), /beside the address.*phone’s camera permission/);
  assert.match(cameraFailure({ name: 'NotFoundError' }), /No camera was found/);
  assert.match(cameraFailure({ name: 'NotReadableError' }), /other apps/);
  assert.deepEqual(parseTicket('LL-ABC123'), { code: 'LL-ABC123' });
});
