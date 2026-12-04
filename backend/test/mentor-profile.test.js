import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProfile } from '../src/mentor-profile.js';

test('keeps good profile details and trims them', () => {
  const p = normalizeProfile({
    headline: '  Process coach  ', bio: 'Ten years of  journaling.', years_experience: '10',
    socials: { linkedin: 'www.linkedin.com/in/someone', x: 'https://x.com/someone', website: 'https://example.com' },
    experience: [{ role: 'Risk analyst', place: 'A bank', period: '2015-2020', about: 'Position sizing' }, { role: '' }],
    channels: [{ label: 'YouTube', url: 'https://youtube.com/@someone' }, { label: 'No link', url: '' }],
  });
  assert.equal(p.headline, 'Process coach');
  assert.equal(p.years_experience, 10);
  assert.equal(p.socials.linkedin, 'https://www.linkedin.com/in/someone');
  assert.equal(p.experience.length, 1);
  assert.deepEqual(p.channels.map((c) => c.label), ['YouTube']);
});

test('rejects unsafe links, wrong hosts, bad years and profit promises', () => {
  const bad = (data, message) => assert.throws(() => normalizeProfile(data), message);
  bad({ socials: { website: 'javascript:alert(1)' } }, /valid link|https/);
  bad({ socials: { website: 'http://example.com' } }, /https/);
  bad({ socials: { linkedin: 'https://evil.example/linkedin.com' } }, /linkedin/i);
  bad({ socials: { x: 'https://user:pw@x.com/a' } }, /https/);
  bad({ channels: [{ label: 'Chat', url: 'ftp://x.example' }] }, /https/);
  bad({ years_experience: 99 }, /Years/);
  bad({ bio: 'I guarantee profits every month' }, /promise/i);
});
