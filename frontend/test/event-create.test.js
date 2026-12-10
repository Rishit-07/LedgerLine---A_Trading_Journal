import test from 'node:test';
import assert from 'node:assert/strict';
import { eventFormProblems } from '../src/features/events/create-validation.js';
import { venueMapUrls } from '../src/features/events/venue.js';

const base = { title: 'Review', starts: new Date('2027-04-01T07:00:00Z'), ends: new Date('2027-04-01T08:30:00Z'),
  format: 'in_person', city: 'bengaluru-in', venue: 'Cubbon Park', venuePublic: false, meeting: '', capacity: '', visibility: 'public', questions: [] };
test('blank dates, missing city and bad numbers flag the exact inputs', () => {
  const problems = eventFormProblems({ ...base, title: ' < > ', starts: new Date(''), ends: new Date(''), city: '', capacity: '0' });
  assert.deepEqual(Object.keys(problems), ['title', 'startsAt', 'endsAt', 'cityKey', 'capacity']);
  assert.deepEqual(eventFormProblems(base), {});
});
test('publishing an address is explicit and choice options must be distinct', () => {
  const questions = [{ type: 'choice', label: 'Experience?', options: ['Beginner', 'Beginner'] }];
  assert.deepEqual(Object.keys(eventFormProblems({ ...base, venue: '', venuePublic: true, questions })), ['venue', 'q0-options']);
  assert.deepEqual(eventFormProblems({ ...base, venue: '' }), {});
});
test('map URLs use the actual address and never treat it as markup, a URL, or a query parameter', () => {
  const urls = venueMapUrls({ ...base, city: 'Bengaluru', country: 'IN', venue: 'Hall #2 & q=evil' });
  assert.equal(new URL(urls.embed).hostname, 'www.google.com');
  assert.equal(new URL(urls.embed).searchParams.get('q'), 'Hall #2 & q=evil, Bengaluru, IN');
  assert.equal(new URL(urls.directions).searchParams.get('destination'), 'Hall #2 & q=evil, Bengaluru, IN');
  assert.equal(venueMapUrls({ ...base, format: 'online' }), null);
  assert.equal(venueMapUrls({ ...base, venue: undefined }), null);
});

test('the selected venue pin overrides address inference without requiring address text', () => {
  const e = { ...base, city: 'Bengaluru', country: 'IN', venue: '', venuePublic: true, venuePin: { lat: 12.123456, lon: 77.234567 } };
  assert.deepEqual(eventFormProblems(e), {});
  const urls = venueMapUrls(e);
  assert.equal(urls.address, 'Pinned venue in Bengaluru');
  assert.equal(new URL(urls.embed).searchParams.get('q'), '12.123456,77.234567');
  assert.equal(new URL(urls.directions).searchParams.get('destination'), '12.123456,77.234567');
  assert.equal(venueMapUrls({ ...e, venuePin: { lat: 100, lon: 0 } }), null);
});
