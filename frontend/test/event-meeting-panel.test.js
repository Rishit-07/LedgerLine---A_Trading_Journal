import test from 'node:test';
import assert from 'node:assert/strict';
import { canEditMeeting, manualMeetingLink, meetingDetails } from '../src/features/events/meeting-panel.js';

const event = {slug:'event', title:'Journal club', about:'A roundtable\nBring notes.', status:'live',
  format:'online', startsAt:'2030-07-12T15:00:00.000Z', endsAt:'2030-07-12T16:00:00.000Z', tz:'Asia/Kolkata'};
test('only the host can manage a scheduled or running online meeting from this panel', () => {
  const now = Date.parse('2030-07-12T15:30:00Z');
  assert.equal(canEditMeeting(event,'host',now),true);
  for (const role of ['co_host','checkin',null]) assert.equal(canEditMeeting(event,role,now),false);
  assert.equal(canEditMeeting({...event,format:'in_person'},'host',now),false);
  assert.equal(canEditMeeting({...event,status:'cancelled'},'host',now),false);
  assert.equal(canEditMeeting(event,'host',Date.parse(event.endsAt)),false);
});
test('confirmation uses the saved title, full About, schedule and time zone', () => {
  assert.deepEqual(meetingDetails(event),{title:event.title,about:event.about,startsAt:event.startsAt,endsAt:event.endsAt,tz:event.tz});
  assert.equal(meetingDetails({...event,about:null}).about,'');
});
test('hosts can paste a secure link or remove a saved link without using Google', () => {
  assert.equal(manualMeetingLink(' https://example.com/room?one=2 '),'https://example.com/room?one=2');
  assert.equal(manualMeetingLink(''),'');
  assert.equal(manualMeetingLink('http://example.com/room'),null);
  assert.equal(manualMeetingLink('https://'),null);
  assert.equal(manualMeetingLink('https://user:pass@example.com'),null);
  assert.equal(manualMeetingLink('https://example.com/name with spaces'),null);
});
