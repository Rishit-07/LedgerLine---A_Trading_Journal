import test from 'node:test';
import assert from 'node:assert/strict';
import { MATRIX, can, cleanFormFields, validateAnswers, newTicket, hashToken, normaliseCode, isToken, icsFor, shapeEvent, slugify, ticketUrl } from '../src/events-core.js';
import { cityByKey, CITIES } from '../src/event-cities.js';
import { renderEventMail } from '../src/event-mail.js';

const ev = { cohost_can_invite: false, cohost_can_cancel: false, staff_see_list: false };

test('role matrix: every cell, with the host switches off', () => {
  const expect = {
    seeNames: [1, 1, 1], seeAnswers: [1, 1, 0], seeFullList: [1, 1, 0], decide: [1, 1, 0], removeGuest: [1, 0, 0], scan: [1, 1, 1], edit: [1, 1, 0],
    message: [1, 1, 0], invite: [1, 0, 0], changeRoles: [1, 0, 0], setPermissions: [1, 0, 0], cancel: [1, 0, 0], delete: [1, 0, 0],
  };
  assert.deepEqual(Object.keys(expect).sort(), Object.keys(MATRIX).sort());
  for (const [action, cells] of Object.entries(expect)) {
    ['host', 'co_host', 'checkin'].forEach((role, i) => assert.equal(can(role, action, ev), Boolean(cells[i]), `${role} ${action}`));
    assert.equal(can(null, action, ev), false, `nobody ${action}`);
  }
});

test('role matrix: the three host switches open exactly their own cell', () => {
  assert.equal(can('co_host', 'invite', { ...ev, cohost_can_invite: true }), true);
  assert.equal(can('co_host', 'cancel', { ...ev, cohost_can_cancel: true }), true);
  assert.equal(can('co_host', 'delete', { ...ev, cohost_can_cancel: true }), false);
  assert.equal(can('checkin', 'seeFullList', { ...ev, staff_see_list: true }), true);
  assert.equal(can('checkin', 'seeAnswers', { cohost_can_invite: true, cohost_can_cancel: true, staff_see_list: true }), false);
  assert.equal(can('co_host', 'changeRoles', { cohost_can_invite: true, cohost_can_cancel: true }), false);
  assert.equal(can('co_host', 'setPermissions', { cohost_can_invite: true }), false);
});

test('form builder validates types, options and size', () => {
  const ok = cleanFormFields([{ type: 'short', label: ' Name  ', required: true }, { type: 'choice', label: 'Level', options: ['A', 'B', 'A'] }]);
  assert.equal(ok[0].label, 'Name'); assert.deepEqual(ok[1].options, ['A', 'B']);
  assert.throws(() => cleanFormFields([{ type: 'file', label: 'x' }]), { status: 400 });
  assert.throws(() => cleanFormFields([{ type: 'choice', label: 'x', options: ['only'] }]), { status: 400 });
  assert.throws(() => cleanFormFields(Array.from({ length: 13 }, () => ({ type: 'short', label: 'x' }))), { status: 400 });
});

test('answers: required fields, caps, link check, and a snapshot of each question', () => {
  const fields = [
    { id: 'a', type: 'long', label: 'Why?', options: [], required: true }, { id: 'b', type: 'choice', label: 'Level', options: ['Low', 'High'], required: true },
    { id: 'c', type: 'checkbox', label: 'Agree', options: [], required: true }, { id: 'd', type: 'link', label: 'Link', options: [], required: false }];
  const bad = validateAnswers(fields, { a: '', b: 'Mid', c: false, d: 'javascript:alert(1)' });
  assert.equal(bad.ok, false); assert.deepEqual(Object.keys(bad.problems).sort(), ['a', 'b', 'c', 'd']);
  const good = validateAnswers(fields, { a: '<b>x</b>'.repeat(1000), b: 'High', c: true, d: 'https://example.com/me' });
  assert.equal(good.ok, true);
  assert.ok(good.answers[0].value.length <= 1500); assert.ok(!good.answers[0].value.includes('<'));
  assert.deepEqual(good.answers.map((x) => x.label), ['Why?', 'Level', 'Agree', 'Link']);
});

test('tickets: 128-bit token, only its hash is stored, short code is separate, QR url holds no name or email', () => {
  const t = newTicket({});
  assert.ok(isToken(t.token)); assert.equal(Buffer.from(t.token, 'base64url').length, 16);
  assert.deepEqual(t.hash, hashToken(t.token)); assert.notEqual(t.token, t.code);
  assert.match(t.code, /^LL-[0-9A-HJKMNP-TV-Z]{6}$/);
  assert.equal(normaliseCode(t.code.toLowerCase().replace('-', ' ')), t.code);
  assert.equal(normaliseCode('LL-ILOUUU'), null);
  assert.equal(ticketUrl('https://app.test', 'sunday', t.token), `https://app.test/e/sunday/t/${t.token}`);
  assert.notEqual(newTicket({}).token, t.token);
});

test('privacy: the venue and meeting link go only to going guests and the team', () => {
  const e = { id: '1', slug: 's', title: 'T', about: '', cover: 'minimal', format: 'in_person', city: 'Mumbai', country: 'IN', lat: 19.076, lon: 72.8777, venue_private: 'Secret Hall', meeting_url_private: 'https://meet.test/x', starts_at: '2026-12-13T05:30:00Z', ends_at: '2026-12-13T07:00:00Z', tz: 'Asia/Kolkata', visibility: 'public', status: 'live' };
  for (const status of [null, 'pending', 'waitlisted', 'declined', 'cancelled', 'offered']) {
    const out = JSON.stringify(shapeEvent(e, { status }));
    assert.ok(!out.includes('Secret Hall') && !out.includes('meet.test'), status);
  }
  assert.equal(shapeEvent(e, { status: 'going' }).venue, 'Secret Hall');
  assert.equal(shapeEvent(e, { status: 'checked_in' }).meetingUrl, 'https://meet.test/x');
  assert.equal(shapeEvent(e, { role: 'checkin' }).venue, 'Secret Hall');
  assert.deepEqual(shapeEvent(e).pin, { lat: 19.076, lon: 72.8777 });
});

test('cities are a fixed table; a client can never send its own coordinates', () => {
  assert.ok(CITIES.length > 100); assert.equal(cityByKey('mumbai-in').name, 'Mumbai'); assert.equal(cityByKey('19.07,72.87'), null);
});

test('ics has the time, a one hour alarm and no venue unless given', () => {
  const e = { id: 'abc', title: 'Review, weekly', about: 'Bring a trade', starts_at: '2026-12-13T05:30:00Z', ends_at: '2026-12-13T07:00:00Z', status: 'live' };
  const text = icsFor(e, { where: 'Hall; 3rd floor', url: 'https://app.test/e/x', now: new Date('2026-12-09T00:00:00Z') });
  assert.match(text, /DTSTART:20261213T053000Z/); assert.match(text, /TRIGGER:-PT1H/); assert.match(text, /LOCATION:Hall\\; 3rd floor/); assert.match(text, /SUMMARY:Review\\, weekly/);
  assert.ok(!icsFor(e).includes('LOCATION'));
});

test('slugs are url safe', () => { assert.equal(slugify('Sunday  Journal Review!'), 'sunday-journal-review'); assert.equal(slugify('日本', 'ab12'), 'event-ab12'); });

test('emails: request mail hides the venue, approval mail carries it, the QR holds no name or email', async () => {
  const e = { id: 'i', slug: 'sjr', title: 'Sunday journal review', about: '', format: 'in_person', city: 'Mumbai', venue_private: 'The Collective, Hill Road', meeting_url_private: '', starts_at: '2026-12-13T05:30:00Z', ends_at: '2026-12-13T07:00:00Z', tz: 'Asia/Kolkata' };
  const t = newTicket({});
  const asked = await renderEventMail('requested', e, { origin: 'https://app.test', name: 'Aarav' });
  assert.ok(!asked.html.includes('Hill Road') && !asked.text.includes('Hill Road')); assert.equal(asked.attachments.length, 0);
  const ok = await renderEventMail('approved', e, { origin: 'https://app.test', name: 'Aarav', ticket: { token: t.token, code: t.code } });
  assert.ok(ok.html.includes('Hill Road')); assert.match(ok.html, /application\/ld\+json/); assert.match(ok.html, /EventReservation/);
  assert.equal(ok.attachments[0].cid, 'ticket-qr'); assert.ok(!ok.html.includes(t.token));
  assert.equal(ok.subject, 'Registration approved for Sunday journal review');
  assert.equal((await renderEventMail('confirmed', e, { origin: 'https://app.test', ticket: { token: t.token, code: t.code } })).subject, 'You are confirmed for Sunday journal review');
});

test('shiftLocal keeps the local clock time across clock changes and clamps short months', async () => {
  const { shiftLocal } = await import('../src/events-core.js');
  const kolkata = new Date('2026-12-11T13:30:00Z');
  assert.equal(+shiftLocal(kolkata, 'Asia/Kolkata', 2, 'week') - +kolkata, 14 * 864e5);
  const ny = new Date('2027-03-04T00:00:00Z'); // 7pm EST on 3 March, clocks change on 14 March
  assert.equal(shiftLocal(ny, 'America/New_York', 2, 'week').toISOString(), '2027-03-17T23:00:00.000Z'); // still 7pm, now EDT
  assert.equal(shiftLocal(new Date('2027-01-31T10:00:00Z'), 'UTC', 1, 'month').toISOString(), '2027-02-28T10:00:00.000Z');
});
