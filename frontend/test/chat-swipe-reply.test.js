import assert from 'node:assert/strict';
import test from 'node:test';
import {bindSwipeReply} from '../src/features/chat/swipe-reply.js';

function fixture(){
 const card=new EventTarget(),values=new Set(),style=new Map();
 card.classList={add:k=>values.add(k),remove:(...ks)=>ks.forEach(k=>values.delete(k)),toggle:(k,v)=>v?values.add(k):values.delete(k)};
 card.style={setProperty:(k,v)=>style.set(k,v),removeProperty:k=>style.delete(k)};
 card.isConnected=true;
 let replies=0;
 bindSwipeReply(card,()=>replies++);
 const event=(type,x=0,y=0,{target,...extra}={})=>{
  const e=Object.assign(new Event(type),{pointerId:1,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:y,...extra});
  if(target)Object.defineProperty(e,'target',{value:target});
  card.dispatchEvent(e);
 };
 return {card,event,values,style,replies:()=>replies};
}
test('right swipe previews reply and commits once after release',()=>{
 const f=fixture();
 f.event('pointerdown');f.event('pointermove',80,5);
 assert.ok(f.values.has('ch-reply-armed'));
 assert.equal(f.replies(),0);
 f.event('pointerup',80,5);f.event('pointerup',80,5);
 assert.equal(f.replies(),1);
 assert.equal(f.style.size,0);
});
test('vertical, left, partial and dragged-back gestures do not reply',()=>{
 for(const [moves,end] of [[[[7,23],[80,70]],[80,70]],[[[-25,3]],[-80,6]],[[[35,3]],[35,3]],[[[80,3],[20,4]],[20,4]]]){
  const f=fixture();
  f.event('pointerdown');for(const move of moves)f.event('pointermove',...move);
  f.event('pointerup',...end);
  assert.equal(f.replies(),0);
  assert.equal(f.values.size,0);
 }
});
test('preserves mouse, interactive controls, cancellation and removed messages',()=>{
 for(const mode of ['mouse','control','cancel','detached','multitouch','longpress']){
  const f=fixture();
  f.event('pointerdown',0,0,mode==='mouse'?{pointerType:'mouse'}:mode==='control'?{target:{closest:()=>true}}:{});
  f.event('pointermove',80,4);
  if(mode==='cancel')f.event('pointercancel');
  if(mode==='longpress')f.event('contextmenu');
  if(mode==='multitouch')f.event('pointerdown',0,0,{isPrimary:false,pointerId:2});
  if(mode==='detached')f.card.isConnected=false;
  f.event('pointerup',80,4);
  assert.equal(f.replies(),0,mode);
 }
});
test('the row handles the gesture, while only the bubble receives transform state',()=>{
 const hitbox=new EventTarget(), visual=fixture();
 hitbox.isConnected=true;
 let replied=0;
 bindSwipeReply(hitbox,()=>replied++,visual.card);
 for(const [type,x] of [['pointerdown',0],['pointermove',80],['pointerup',80]]){
  const e=Object.assign(new Event(type),{pointerId:1,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:0});
  Object.defineProperty(e,'target',{value:{closest:()=>null}});
  hitbox.dispatchEvent(e);
  if(type==='pointermove')assert.ok(visual.values.has('ch-reply-armed'));
 }
 assert.equal(replied,1);
 assert.equal(visual.style.size,0);
});
