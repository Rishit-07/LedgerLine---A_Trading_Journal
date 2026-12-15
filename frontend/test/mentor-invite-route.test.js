import assert from 'node:assert/strict';
import test from 'node:test';
import {mentorInviteToken,mentorInviteHash,mentorInviteDestination,
  rememberMentorVerification,resumeMentorVerification,clearMentorVerification} from '../src/features/mentorship/invite-route.js';

const code = 'A'.repeat(43);
const destination = '/mentor/join#mentor-invite=' + code;
test('mentor invites stay on the fixed same-origin join route', () => {
  assert.equal(mentorInviteToken('?token='+code),code);
  assert.equal(mentorInviteToken('',mentorInviteHash(code)),code);
  assert.equal(mentorInviteDestination(destination),destination);
  assert.equal(mentorInviteToken('?token='+code+'&token='+code),'');
  assert.equal(mentorInviteToken('?token=short'),'');
  assert.equal(mentorInviteDestination('/mentor/join?next=/dashboard#mentor-invite='+code),null);
  assert.equal(mentorInviteDestination('https://example.test'+destination),null);
});
test('verification resumption is scoped to the account and ends on use or expiry', () => {
  const values = new Map();
  const storage={getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)};
  rememberMentorVerification('invitee',destination,storage,0);
  assert.equal(resumeMentorVerification('someone-else',storage,1),null);
  assert.equal(resumeMentorVerification('invitee',storage,1),destination);
  assert.equal(resumeMentorVerification('invitee',storage,30*60*1000),null);
  rememberMentorVerification('invitee',destination,storage,0);
  clearMentorVerification('invitee',storage);
  assert.equal(resumeMentorVerification('invitee',storage,1),null);
});
