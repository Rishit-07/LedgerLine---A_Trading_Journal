import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { profileInitials, takeNameGraphemes } from '../src/pages/profile-name.js';
import { portfolioBioLength, PORTFOLIO_BIO_MAX } from '../../src/config/portfolio-bio.mjs';
import { reviewMetaTraderReports, importMetaTraderReports } from '../src/features/metatrader/report-batch.js';

test('avatar text preserves joiners, modifiers, flag pairs, and combining characters in display names', () => {
  assert.equal(profileInitials(' 👩🏽‍💻 🇮🇳 '), '👩🏽‍💻🇮🇳');
  assert.equal(profileInitials('e\u0301xample Trader'), 'E\u0301T');
  assert.equal(profileInitials(' '), 'L');
  assert.equal(takeNameGraphemes('🏳️‍🌈🧑🏼‍🤝‍🧑🏽Z', 2), '🏳️‍🌈🧑🏼‍🤝‍🧑🏽');
});

test('a 5,000-word portfolio bio gets a visible excess, with no silent truncation', () => {
  const pasted = Array(5000).fill('word').join(' ');
  const check = portfolioBioLength(pasted);
  assert.equal(check.count,pasted.length);
  assert.equal(check.excess,pasted.length-PORTFOLIO_BIO_MAX);
  assert.match(check.message,/Keep your bio to 1,000 characters/);
  assert.equal(portfolioBioLength('a'.repeat(PORTFOLIO_BIO_MAX)).message,'');
  assert.match(portfolioBioLength('a'.repeat(PORTFOLIO_BIO_MAX+1)).message,/1 more character\./);
});

test('an interrupted MT5 review retains the same file and can rerun without asking for a new file', async () => {
  const file = new File(['report'], 'test.csv');
  const offline = Object.assign(new Error('Network unavailable'), { reason:'offline' });
  const [failed] = await reviewMetaTraderReports([file], async () => { throw offline; });
  assert.equal(failed.file,file);
  assert.equal(failed.recoverable,true);
  assert.match(failed.error,/stays selected/);
  const actions = [];
  const [resumed] = await reviewMetaTraderReports([failed.file], async ({action}) => { actions.push(action); return {}; });
  assert.equal(resumed.file,file);
  assert.deepEqual(actions,['import_check','preview']);
  assert.equal(resumed.error,undefined);
  const [invalid] = await reviewMetaTraderReports([file], async () => { throw Object.assign(new Error('Not a report'),{ status:400 }); });
  assert.equal(invalid.recoverable,false);
});

test('disconnect during an MT5 write explains uncertainty without discarding the report', async () => {
  const file = new File(['report'], 'test.csv');
  const [failed] = await importMetaTraderReports([file], null, async () => {
    throw Object.assign(new Error('Network unavailable'), { reason:'offline',attemptedWrite:true });
  });
  assert.equal(failed.file,file);
  assert.match(failed.error,/before import could be confirmed/);
  assert.match(failed.error,/saved trades won’t be imported twice/);
});

test('support upload keeps offline files and explicitly flags uncertain writes without retrying them', async () => {
  const { sendTicketAttachments } = await import('../src/features/tickets/attachment-recovery.js');
  const files = ['persisted.txt','unknown.txt','not-sent.txt'].map(name=>new File(['draft'],name));
  let online = true, reads = 0;
  const attempted = [];
  const result = await sendTicketAttachments(files,{
    isOnline:()=>online,maxBytes:100,read:async()=>{reads++;return 'data';},write:async file=>{
      attempted.push(file.name);
      if(file===files[1]){
        online=false;
        throw Object.assign(new Error('disconnected'),{reason:'offline',attemptedWrite:true});
      }
    },
  });
  assert.deepEqual(attempted,['persisted.txt','unknown.txt']);
  assert.equal(reads,2);
  assert.equal(result.uncertain,true);
  assert.deepEqual(result.kept,files.slice(1));
  assert.deepEqual(result.failed,['unknown.txt (upload not confirmed)','not-sent.txt (offline)']);
});

test('camera denial provides an optional photo upload without bypassing mandatory live proof', async () => {
  const { mentorCameraMessage } = await import('../src/features/spaces/camera-message.js');
  const denied = new DOMException('Denied','NotAllowedError');
  assert.match(mentorCameraMessage(denied,false),/upload a profile photo/);
  assert.doesNotMatch(mentorCameraMessage(denied,true),/upload a profile photo/);
  assert.match(mentorCameraMessage(denied,true),/saved application stays available/);
});

test('blocked push is not re-prompted and concurrent optional asks share one prompt',async()=>{
  const {requireBrowserNotifications} = await import('../src/features/notifications/push.js');
  let prompts=0, respond;
  const notification={permission:'default',requestPermission(){prompts++;return new Promise(resolve=>{respond=resolve;});}};
  const first=requireBrowserNotifications(notification),second=requireBrowserNotifications(notification);
  assert.equal(prompts,1);
  notification.permission='denied';respond('denied');
  for(const result of await Promise.allSettled([first,second])){
    assert.equal(result.status,'rejected');
    assert.match(result.reason.message,/In-app and email settings are unchanged/);
  }
  await assert.rejects(requireBrowserNotifications(notification),/blocked/);
  assert.equal(prompts,1);
});
