import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberNewAccount,hasTwoStepWelcome,claimTwoStepWelcome} from '../src/two-step-welcome-state.js';

test('only a confirmed new nonadmin account gets a single per-browser welcome',()=>{
 const map=new Map(), storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 rememberNewAccount('existing',{admin:false},storage);
 rememberNewAccount('admin',{admin:true,newlyCreated:true},storage);
 assert.equal(hasTwoStepWelcome('existing',storage),false);
 assert.equal(hasTwoStepWelcome('admin',storage),false);
 rememberNewAccount('new',{admin:false,newlyCreated:true},storage);
 assert.equal(hasTwoStepWelcome('new',storage),true);
 assert.equal(claimTwoStepWelcome('new',storage),true);
 rememberNewAccount('new',{admin:false,newlyCreated:true},storage);
 assert.equal(claimTwoStepWelcome('new',storage),false);
 assert.equal(hasTwoStepWelcome('another',storage),false);
});
test('storage failures never delay authentication or produce repeated prompts',()=>{
 const broken={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
 assert.doesNotThrow(()=>rememberNewAccount('new',{admin:false,newlyCreated:true},broken));
 assert.equal(claimTwoStepWelcome('new',broken),false);
});
