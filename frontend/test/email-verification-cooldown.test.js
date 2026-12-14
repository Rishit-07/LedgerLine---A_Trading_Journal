import assert from 'node:assert/strict';
import test from 'node:test';
import {afterVerificationSend, verificationResendState, resendTimer} from '../src/pages/email-verification-cooldown.js';

test('the first delivery does not use either manual resend; the second resend starts a minute timer',()=>{
 const now=100_000;
 const initial=afterVerificationSend(null,now);
 assert.deepEqual(initial,{sent:true,count:0,availableAt:0});
 const first=afterVerificationSend(initial,now+1000);
 assert.deepEqual(first,{sent:true,count:1,availableAt:0});
 const second=afterVerificationSend(first,now+2000);
 assert.deepEqual(second,{sent:true,count:0,availableAt:now+62_000});
 assert.equal(resendTimer(second.availableAt,now+2000),'1:00');
 assert.equal(resendTimer(second.availableAt,now+61_200),'0:01');
 const reopened=verificationResendState(second,now+62_001);
 assert.deepEqual(reopened,{sent:true,count:0,availableAt:0});
 assert.equal(afterVerificationSend(reopened,now+63_000).count,1);
});
test('a provider cooldown can be restored, and bad stored timestamps cannot create a permanent wait',()=>{
 const now=100_000;
 assert.equal(verificationResendState({sent:true,availableAt:now+180_000},now).availableAt,now+180_000);
 assert.equal(verificationResendState({sent:true,availableAt:now+300_000},now).availableAt,0);
 assert.equal(verificationResendState({sent:'yes',count:-2,availableAt:'later'},now).sent,false);
});
