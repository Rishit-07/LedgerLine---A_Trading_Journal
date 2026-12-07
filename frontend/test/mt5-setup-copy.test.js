import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('MT5 setup distinguishes the global allowlist from read-only EA permissions and tells users how to finish', async () => {
  const wizard = await readFile(new URL('../src/features/metatrader/mt5-wizard.js', import.meta.url), 'utf8');
  assert.match(wizard, /Tools → Options → Expert Advisors.*Allow WebRequest for listed URL/);
  assert.match(wizard, /Leave “Allow Algo Trading,” “Allow modification of Signals settings,” and “Allow DLL imports” off for this bridge/);
  assert.match(wizard, /leave the global Algo Trading and other permission settings as they are/);
  assert.match(wizard, /In Inputs, paste this code into PairingCode and select OK/);
  assert.match(wizard, /Terminal connected.*First trade imported/);
  assert.match(wizard, /Mobile and web MT5 cannot run this bridge; use report import instead/);
});
