import assert from 'node:assert/strict';
import test from 'node:test';
import {captureRemovalGap,collapseRemovalGap} from '../src/features/chat/removal-motion.js';

test('reduced motion and unavailable animation do not measure or leave a removal gap',()=>{
 const row={animate(){},getBoundingClientRect(){assert.fail('should not measure');}};
 assert.equal(captureRemovalGap(row,()=>true),null);
 assert.equal(captureRemovalGap({},()=>false),null);
});

test('removal plays an empty, inert height transition and cleans up when canceled or finished',async()=>{
 for(const failure of [false,true]){
  const gap={height:60,before:'7'}, before={dataset:{messageId:'7'}};
  let inserted=false,removed=false;
  const spacer={
   style:{},setAttribute(k,v){assert.equal(k,'aria-hidden');assert.equal(v,'true');},
   animate(frames){assert.deepEqual(frames,[{height:'60px'},{height:'0px'}]);return {finished:failure?Promise.reject(Error('canceled')):Promise.resolve()};},
   remove(){removed=true;}
  };
  collapseRemovalGap({
   scrollHeight:100,scrollTop:20,clientHeight:50,
   ownerDocument:{createElement:()=>spacer},
   querySelector:()=>before,querySelectorAll:()=>[before],
   insertBefore(el,anchor){assert.equal(el,spacer);assert.equal(anchor,before);inserted=true;}
  },gap);
  assert.equal(inserted,true);
  assert.equal(removed,false);
  await Promise.resolve();
  assert.equal(removed,true);
 }
});
