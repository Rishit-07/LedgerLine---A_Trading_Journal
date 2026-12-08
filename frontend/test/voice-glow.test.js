import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source=await readFile(new URL('../src/components/voice-glow.js',import.meta.url),'utf8');
const {voiceLevel,voiceEnvelope}=await import('data:text/javascript;base64,'+Buffer.from(source.replace(/^import .*;$/m,'')).toString('base64'));
test('voice intensity follows actual amplitude and leaves room noise dark',()=>{
  assert.equal(voiceLevel(new Float32Array(16).fill(.009)),0);
  const quiet=voiceLevel(new Float32Array([.05,-.05,.05,-.05]));
  assert.ok(quiet>0 && quiet<.5);
  assert.ok(voiceLevel(new Float32Array([.12,-.10,.11,.08]))>quiet);
  assert.equal(voiceLevel([NaN]),0);
  assert.ok(voiceLevel([.22,-.22])>voiceLevel([.14,-.14]));
  assert.ok(voiceLevel([.31,-.31])<1);
  assert.equal(voiceLevel([1,-1]),1);
});
test('the playback fallback measures the loaded sound locally in time order',()=>{
  const input=new Float32Array(1200), rate=16000;
  input.fill(.13,400,800);
  assert.deepEqual([...voiceEnvelope(input,rate)].map(n=>Math.round(n*10)),[0,5,0]);
  assert.deepEqual([...voiceEnvelope(input,0)],[]);
});
