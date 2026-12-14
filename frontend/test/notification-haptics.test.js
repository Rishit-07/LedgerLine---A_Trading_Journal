import test from 'node:test';
import assert from 'node:assert/strict';
import {notificationHaptic} from '../src/features/notifications/store.js';

test('only live battle invitations and acceptance notices classify as challenge feedback',()=>{
 const row={kind:'community',target_url:'/friends',title:'A friend challenged you to a 7-day streak battle',body:'Open Friends to accept or decline.'};
 assert.equal(notificationHaptic(row),'challengeIncoming');
 assert.equal(notificationHaptic({...row,body:'The 7-day battle has started.'}),'challengeAccepted');
 assert.equal(notificationHaptic({...row,body:'You won this one. Good battle.'}),undefined);
 assert.equal(notificationHaptic({...row,target_url:'/events'}),undefined);
 assert.equal(notificationHaptic({...row,kind:'system'}),undefined);
});
