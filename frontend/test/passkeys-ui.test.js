import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('the passkey button is hidden until the browser and server both support passkeys, and never shows on sign-up', async () => {
  const html = await read('../src/pages/sign-in.html');
  const button = html.match(/<button\b[^>]*\bdata-passkey(?=[\s>])[^>]*>[\s\S]*?<\/button\s*>/)?.[0];
  assert.ok(button, 'passkey button is present in the sign-in markup');
  assert.match(button, /^<button\b[^>]*\bhidden(?=[\s>])/);
  assert.match(button, /<svg\b[^>]*\baria-hidden="true"[^>]*\bfocusable="false"/);
  assert.match(button.replace(/<svg\b[\s\S]*?<\/svg>/, ''), />\s*Sign in with a passkey\s*<\/button\s*>/);
  const auth = await read('../src/auth.js');
  assert.match(auth, /passkeysAvailable\(\)\.then\(\(ready\) => \{ if \(ready && page\.isConnected\) passkey\.hidden = false; \}\)/);
  assert.match(auth, /passkey\.addEventListener\('click', \(\) => \{\s*if \(creating\) return;/);
  assert.match(await read('../src/pages/sign-in-layout.css'), /\.is-signup \.au-passkey \{\s*display: none;/);
});

test('Settings keeps the passkey section hidden unless the server reports it available, and shows names as text', async () => {
  const ui = await read('../src/pages/account-passkeys.js');
  assert.match(ui, /data-passkeys hidden>/);
  assert.match(ui, /if \(!data\.available\) \{ root\.hidden = true; return; \}/);
  assert.doesNotMatch(ui, /innerHTML\s*=/);   // names from the server are only ever set as text
  assert.match(ui, /confirm\('Remove "'/);
});

test('every passkey call goes to the server, and a signed-out call never carries a token', async () => {
  const code = await read('../src/passkeys.js');
  assert.match(code, /'\/api\/passkeys\/login\/options', \{ body: \{\} \}/);
  assert.match(code, /'\/api\/passkeys\/login\/verify', \{ body: \{ response: assertion \} \}/);
  assert.doesNotMatch(code, /login\/(options|verify)[^\n]*signedIn/);
  assert.match(code, /signInWithCustomToken\(auth, token\)/);
  assert.doesNotMatch(code, /localStorage|sessionStorage/);
});
