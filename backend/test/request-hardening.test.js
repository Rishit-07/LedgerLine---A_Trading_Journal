import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readJson } from '../src/http.js';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { send } from '../src/http.js';

// Load the actual handlers without bringing in the archive/DB packages.
const source = readFileSync(new URL('../src/account-data.js', import.meta.url), 'utf8');
const createAccountDataApi = runInNewContext(
  source.slice(source.indexOf('const recentlyAuthenticated')).replace('export function', 'function')
    + '\ncreateAccountDataApi;', { readJson, send }
);

function request(data, headers = {}) {
  return Object.assign(Readable.from([Buffer.from(JSON.stringify(data))]), {
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('JSON body limits check both declared and streamed size', async () => {
  assert.deepEqual(await readJson(request({}, { 'content-length': '1000' }), 20), { error: 413 });
  assert.deepEqual(await readJson(request({ value: 'a'.repeat(100) }), 20), { error: 413 });
  assert.deepEqual(await readJson(request({ ok: true }), 20), { data: { ok: true } });
});

test('bulk trade removal requires recent sign-in before contacting the database', async () => {
  let queried = false;
  const pool = { connect() { queried = true; throw new Error('No database in this unit test'); } };
  for (const auth_time of [undefined, Math.floor(Date.now() / 1000) - 660]) {
    const api = createAccountDataApi(pool, async () => ({ uid: 'fixture-user', auth_time }));
    const response = {
      writeHead(status) { this.status = status; },
      end(body) { this.data = JSON.parse(body); },
    };
    await api.clearTrades(request({ confirm: 'DELETE MY TRADES' }), response);
    assert.equal(response.status, 401);
    assert.equal(response.data.reauthenticate, true);
    assert.equal(queried, false);
  }
});
