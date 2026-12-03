import test from 'node:test';
import assert from 'node:assert/strict';
import { clubInviteCode, clubInviteDestination, clubInviteHash, clubInvitePageHash } from '../src/features/clubs/invite-route.js';

const code='01234567-89ab-4cde-8fab-0123456789ab';
const hash='#invite='+code;
test('club invite fragments round trip only full UUIDs on the allowed pages',()=>{
  assert.equal(clubInviteHash(code.toUpperCase()),hash);
  assert.equal(clubInviteCode(new URL('https://example.invalid/clubs'+hash).hash),code);
  assert.equal(clubInviteDestination('/clubs'+hash),'/clubs'+hash);
  assert.equal(clubInvitePageHash('/onboarding',hash),hash);
  assert.equal(clubInvitePageHash('/clubs',hash),hash);
  for(const path of ['/spaces','/dashboard','/auth','/clubs/123'])assert.equal(clubInvitePageHash(path,hash),'');
});
test('invite parsing rejects extra input, query strings, and external destinations',()=>{
  for(const next of ['/clubs?invite='+code,'//other.test/clubs'+hash,'https://other.test/clubs'+hash,'/clubs/'+code+hash,'/clubs'+hash+'&next=x',null])
    assert.equal(clubInviteDestination(next),null);
  for(const fragment of ['#invite=invalid','#else='+code,hash+'/',hash+'%20',null])assert.equal(clubInviteCode(fragment),'');
});
