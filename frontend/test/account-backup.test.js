import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadBackup } from '../src/components/account-backup.js';

const finished = () => {
  const bytes = new Uint8Array(112);
  const footer = new DataView(bytes.buffer,90);
  footer.setUint32(0,0x06054b50,true);
  footer.setUint16(10,1,true);
  footer.setUint32(12,60,true);
  footer.setUint32(16,30,true);
  return new Blob([bytes],{type:'application/zip'});
};

test('uses the ZIP endpoint and passes the completed archive to the download control', async () => {
  const zip=finished();
  let saved;
  await downloadBackup(async(path,method)=>{
    assert.equal(path,'/api/account/export?format=zip'); assert.equal(method,'GET'); return zip;
  }, (...args)=>{saved=args;});
  assert.deepEqual(saved,['ledgerline-backup.zip',zip]);
});

test('an old API response or truncated archive cannot open the reset download gate', async () => {
  const zip=finished();
  for(const invalid of [{tables:{}},zip.slice(0,-3),zip.slice(1)]) {
    await assert.rejects(downloadBackup(async()=>invalid,()=>assert.fail('Incomplete backup offered')), /did not finish/);
  }
});
