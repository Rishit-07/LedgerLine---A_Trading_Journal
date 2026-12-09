import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source=await readFile(new URL('../src/components/voice-glow.js',import.meta.url),'utf8');
const {createVoiceGlow,voiceLevel,voiceEnvelope}=await import('data:text/javascript;base64,'+Buffer.from(source.replace(/^import .*;$/m,'')).toString('base64'));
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

test('voice glow draws at displayed pixel density with a distinct light and dark palette', t => {
  const fills = [];
  const transforms = [];
  const ctx = {
    clearRect(){}, fillRect(){}, beginPath(){}, ellipse(){},
    fill(){ fills.push(this.fillStyle); },
    setTransform(...args){ transforms.push(args); },
  };
  const canvas = { width:300, height:150, getContext:()=>ctx };
  const element = {
    clientWidth:400, clientHeight:40, isConnected:true, dataset:{},
    getBoundingClientRect:()=>({width:344,height:34.4}),
    setAttribute(){}, append(){}, remove(){},
  };
  let dark = false, nextFrame;
  const globals = {
    window:{devicePixelRatio:3},
    document:{createElement:tag=>tag==='canvas' ? canvas : element,
      documentElement:{classList:{contains:name=>name==='dark' && dark}}},
    matchMedia:()=>({matches:false}),
    requestAnimationFrame:cb=>{ nextFrame=cb; return 1; },
    cancelAnimationFrame:()=>{},
  };
  for(const [name,value] of Object.entries(globals)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});
    t.after(()=>previous ? Object.defineProperty(globalThis,name,previous) : delete globalThis[name]);
  }

  const glow = createVoiceGlow();
  glow.setState('thinking');
  const ms=performance.now()+60;
  nextFrame(ms);
  assert.deepEqual([canvas.width,canvas.height],[1032,103]);
  assert.deepEqual(transforms.at(-1),[1032/400,0,0,103/40,0,0]);
  const parse = color=>color.slice(5,-1).split(',').map(Number);
  const light = fills.splice(0).map(parse);
  assert.ok(light.length>0 && light.some((rgba)=>rgba[3]>.9));
  dark=true;
  nextFrame(ms);
  const darkFrame=fills.map(parse);
  assert.equal(darkFrame.length,light.length);
  const brightness=values=>values.reduce((sum,[r,g,b])=>sum+r+g+b,0);
  assert.ok(brightness(darkFrame)>brightness(light)*1.5);
  glow.dispose();
});
