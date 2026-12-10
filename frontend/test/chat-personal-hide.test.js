import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPersonalHideQueue,personalHideQueue,withoutPersonalMessage,HIDE_UNDO_MS} from '../src/features/chat/personal-hide.js';

function fixture(commit){
  const calls=[], notices=[], timers=new Map();
  let time=0;
  const clock={
    setTimeout(run,ms){const id=Symbol();timers.set(id,{run,due:time+ms});return id;},
    clearTimeout(id){timers.delete(id);}
  };
  const advance=async ms=>{
    time+=ms;
    for(const [id,job] of timers)if(job.due<=time){timers.delete(id);await job.run();}
  };
  const queue=createPersonalHideQueue(async (...args)=>{calls.push(args);await commit?.(...args);},clock);
  queue.subscribe((...args)=>notices.push(args));
  return {queue,notices,calls,advance};
}
test('Delete for me is reversible for eight seconds with no server write',async ()=>{
  const {queue,notices,calls,advance}=fixture();
  assert.equal(HIDE_UNDO_MS,8000);
  assert.equal(queue.hide('a','1'),true);
  assert.equal(queue.get('a').message,'1');
  assert.equal(queue.hide('a','2'),false);
  assert.equal(queue.undo('a','2'),false);
  await advance(7999);
  assert.deepEqual(calls,[]);
  assert.equal(queue.undo('a','1'),true);
  await advance(1);
  assert.deepEqual(calls,[]);
  assert.deepEqual(notices,[['a','1','pending'],['a','1','undone']]);
});
test('expiry commits exact thread/message once even when a different thread undoes',async ()=>{
  const {queue,notices,calls,advance}=fixture();
  queue.hide('a','1');
  queue.hide('b','1');
  queue.undo('b','1');
  await advance(8000);await advance(8000);
  assert.deepEqual(calls,[['a','1']]);
  assert.deepEqual(notices.slice(-2),[['a','1','saving'],['a','1','committed']]);
  assert.equal(queue.undo('a','1'),false);
});
test('failed persistence reveals the existing message and never retries silently',async ()=>{
  const {queue,notices,calls,advance}=fixture(()=>{throw Error('offline');});
  queue.hide('a','1');await advance(8000);await advance(8000);
  assert.equal(queue.get('a'),undefined);
  assert.deepEqual(calls,[['a','1']]);
  assert.deepEqual(notices.at(-1),['a','1','failed']);
});
test('the pending projection hides quoted content without changing original data',()=>{
  const full=[{id:'1',body:'private'},{id:'2',reply:{id:'1',body:'private'}}];
  assert.deepEqual(withoutPersonalMessage(full,'1'),[{id:'2',reply:{id:'1',deleted:true}}]);
  assert.equal(full[1].reply.body,'private');
});
test('soft route rebind sees same user request queue but another auth request does not',()=>{
  const first=()=>{}, second=()=>{};
  const queue=personalHideQueue(first);
  queue.hide('a','1');
  assert.equal(personalHideQueue(first).get('a').message,'1');
  assert.equal(personalHideQueue(second).get('a'),undefined);
  queue.undo('a','1');
});
