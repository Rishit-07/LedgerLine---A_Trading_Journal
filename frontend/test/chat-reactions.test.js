import assert from 'node:assert/strict';
import test from 'node:test';
import {CHAT_REACTIONS,nextReaction,orderedReactions,reactionLabel} from '../src/features/chat/reactions.js';

test('the picker only shows supported reaction types in the same order as its choices',()=>{
  const love={emoji:'❤️',count:3,mine:false}, fire={emoji:'🔥',count:1,mine:true};
  assert.deepEqual(orderedReactions([fire,{emoji:'unsafe',count:4},{emoji:'👍',count:0},love]),[love,fire]);
  assert.equal(CHAT_REACTIONS.length,6);
  assert.equal(reactionLabel('😂'),'Laugh');
});
test('selecting your emoji removes it; another member’s emoji adds or replaces yours',()=>{
  const rows=[{emoji:'❤️',mine:true},{emoji:'🔥',mine:false}];
  assert.equal(nextReaction(rows,'❤️'),null);
  assert.equal(nextReaction(rows,'🔥'),'🔥');
  assert.equal(nextReaction(undefined,'👍'),'👍');
});
