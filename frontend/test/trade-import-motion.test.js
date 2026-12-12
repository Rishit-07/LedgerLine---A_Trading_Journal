import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../src/features/metatrader/import-motion.js',import.meta.url),'utf8');
const {statementRows,importProgress,statementFrame,importScreenTempo} = await import('data:text/javascript;base64,'+Buffer.from(source.replace(/^import .*;$/gm,'')).toString('base64'));

test('the statement takes only a small, safe sample from the current data',()=>{
  const trades=Array.from({length:11},(_,i)=>({symbol:'EUR'+i,side:i%2?'short':'long',closedAt:'2026-12-08T09:35:00Z',accountId:'PRIVATE',notes:'PRIVATE'}));
  const sample=statementRows(trades);
  assert.equal(sample.length,5);
  assert.deepEqual(sample.map(x=>[x.symbol,x.side]),[['EUR0','Buy'],['EUR1','Sell'],['EUR2','Buy'],['EUR3','Sell'],['EUR4','Buy']]);
  assert.ok(sample[0].at);
  assert.ok(!JSON.stringify(sample).includes('PRIVATE'));
  assert.deepEqual(statementRows(null),[]);
});

test('progress shows a numerator only for known, valid counts',()=>{
  assert.deepEqual(importProgress(0,2),{label:'0/2',share:0});
  assert.deepEqual(importProgress(1,2),{label:'1/2',share:.5});
  for(const input of [[2,0],[3,2],[-1,2],[null,2],[1,NaN]])assert.equal(importProgress(...input),null);
});


test('the paper lifts and settles before any strand is released',()=>{
  const start=statementFrame(0), floating=statementFrame(175), settled=statementFrame(365), beforeTear=statementFrame(420), tearing=statementFrame(710);
  assert.ok(start.rise>floating.rise&&floating.rise>settled.rise);
  assert.equal(settled.rise,beforeTear.rise);
  assert.equal(beforeTear.tear,0);
  assert.ok(tearing.tear>0&&tearing.tear<1);
  assert.ok(tearing.rise>beforeTear.rise);
  assert.ok(tearing.roll>beforeTear.roll&&tearing.yaw>beforeTear.yaw);
  assert.ok(tearing.scale<beforeTear.scale);
  assert.equal(statementFrame(1250).tear,1);
});


test('explicit imports leave an extra beat before the statement breaks apart',()=>{
  assert.equal(statementFrame(600/importScreenTempo).tear,0);
  assert.ok(statementFrame(1000/importScreenTempo).tear>0);
  assert.ok(statementFrame(1750/importScreenTempo).tear<1);
});
