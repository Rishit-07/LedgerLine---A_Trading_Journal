import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { importMetaTraderReports, MAX_REPORT_BYTES } from '../src/features/metatrader/report-batch.js';

test('report batches send files in order with the same offset and continue after a failed file', async () => {
  const csv = new File(['report-one'], 'one.csv');
  const malformed = new File(['bad'], 'invalid.html');
  const win = new File([Buffer.from([255,254]), Buffer.from('report-three','utf16le')], 'three.htm');
  const requests = [], starts = [];
  let inFlight=0;
  const results = await importMetaTraderReports([csv, malformed, win], 120, async payload => {
    assert.equal(++inFlight, 1);
    requests.push(payload);
    await Promise.resolve();
    inFlight--;
    if (payload.text==='bad') throw new Error('Unsupported report format.');
    return { imported:1, limited:payload.text==='report-three'?1:0 };
  },(...parts)=>starts.push(parts));
  assert.deepEqual(starts, [[1,3],[2,3],[3,3]]);
  assert.deepEqual(requests,['report-one','bad','report-three'].map(text=>({action:'import',text,offsetMinutes:120})));
  assert.deepEqual(results,[{file:csv,result:{imported:1,limited:0}},{file:malformed,error:'Unsupported report format.'},{file:win,result:{imported:1,limited:1}}]);
});

test('empty or oversized reports do not send a request and upstream markup is not shown', async () => {
  const empty=new File([], 'empty.csv');
  const huge=new File([new Uint8Array(MAX_REPORT_BYTES+1)],'huge.csv');
  const bad=new File(['report'],'bad.html');
  let submitted=0;
  const results=await importMetaTraderReports([empty,huge,bad],0,async()=>{submitted++;throw new Error('<html>internal error</html>');});
  assert.equal(submitted,1);
  assert.match(results[0].error,/empty/);
  assert.match(results[1].error,/over 1.5 MB/);
  assert.equal(results[2].error,'Could not import this report. Try again.');
});
