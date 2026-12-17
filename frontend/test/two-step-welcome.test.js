import test from 'node:test';
import assert from 'node:assert/strict';
import {sawLegacyTwoStepWelcome} from '../src/two-step-welcome-state.js';

test('legacy local state only suppresses prompts already seen; pending or unavailable storage does not block setup',()=>{
 const storage={ getItem:key=>key.endsWith(':seen')?'seen':key.endsWith(':pending')?'pending':null };
 assert.equal(sawLegacyTwoStepWelcome('seen',storage),true);
 assert.equal(sawLegacyTwoStepWelcome('pending',storage),false);
 assert.equal(sawLegacyTwoStepWelcome('new',storage),false);
 assert.equal(sawLegacyTwoStepWelcome('new',{getItem(){throw Error('blocked');}}),false);
});
