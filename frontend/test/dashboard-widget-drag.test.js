import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/features/dashboard/widgets.js', import.meta.url),'utf8');
const dragHandlers = source.slice(source.indexOf('  function clearDrag()'),source.indexOf("  editBtn.addEventListener('click'"));

function fixture() {
  const handlers = new Map();
  const host = { children:[], addEventListener:(name,fn)=>handlers.set(name,fn) };
  const cards = new Map(['a','b','c'].map(id=>[id,{
    parentElement:host,
    dataset:{widget:id},
    closest(){return this;},
    style:{ removeProperty(name){delete this[name];} },
  }]));
  host.children = [...cards.values()];
  const enabled = new Function('host','cards',`
    let edit=true, dragId=null, dragPreview=null, dragPoint=null, layout=[{id:'a'},{id:'b'},{id:'c'}];
    const DEFS={a:{title:'First card'}};
    const signal=undefined, fit=()=>{}, captureMotionLayout=()=>()=>{};
    let announcement, committed=0;
    const touch=()=>{committed++;}, say=text=>{announcement=text;};
    ${dragHandlers}
    return ()=>({layout:layout.map(item=>item.id),announcement,committed});
  `)(host,cards);
  const event = (name,id,x=0)=>handlers.get(name)({target:cards.get(id),dataTransfer:{setData(){}},clientX:x,clientY:0,preventDefault(){}});
  return { event, cards, enabled };
}

test('drag preview shifts neighboring widgets visually, then drop commits and announces once',()=>{
  const {event,cards,enabled}=fixture();
  event('dragstart','a');
  assert.ok(Object.hasOwn(cards.get('a').dataset,'widgetMoving'));
  event('dragover','b',25);
  assert.equal(cards.get('b').style.order,0);
  assert.deepEqual(enabled().layout,['a','b','c']);
  event('dragover','c',26); // Animating neighbors retarget the same pointer; do not reorder again.
  assert.equal(cards.get('c').style.order,2);
  event('drop','a',26);
  assert.deepEqual(enabled().layout,['b','a','c']);
  assert.equal(enabled().committed,1);
  assert.match(enabled().announcement,/position 2 of 3/);
  assert.equal(cards.get('a').style.order,undefined);
});

test('ending a drag without a drop restores the saved visual order',()=>{
  const {event,cards,enabled}=fixture();
  event('dragstart','a');
  event('dragover','c',40);
  event('dragend','a');
  assert.equal(cards.get('a').style.order,undefined);
  assert.equal(cards.get('a').dataset.widgetMoving,undefined);
  assert.deepEqual(enabled().layout,['a','b','c']);
  assert.equal(enabled().committed,0);
});
