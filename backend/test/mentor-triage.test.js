import test from 'node:test';
import assert from 'node:assert/strict';
import { triage } from '../src/mentor-triage.js';

const good = { status: 'pending', submitted_at: '2026-12-17T00:00:00Z', live_photo: 'x', bio: 'I teach position sizing and journaling to beginners, with a weekly review of how they followed their own rules.', certifications: 'Course record, 2024', evidence_links: ['https://example.com/syllabus'], sebi_registered: false, past_students_self_reported: 40 };
const docs = [{ kind: 'id' }, { kind: 'certificate' }];
const now = new Date('2026-12-18T00:00:00Z');
const texts = (t) => t.flags.map((f) => f.text).join(' | ');

test('a complete, plain application comes back clear', () => {
  const t = triage(good, { documents: docs, now });
  assert.equal(t.level, 'clear'); assert.deepEqual(t.flags, []); assert.ok(t.passed.length >= 3);
});
test('missing proof is flagged high', () => {
  const t = triage({ ...good, live_photo: null }, { documents: [{ kind: 'id' }], now });
  assert.equal(t.level, 'review'); assert.match(texts(t), /live camera photo/); assert.match(texts(t), /proof of teaching/);
});
test('promising returns is high, selling tips is a warning, and teaching about them is only a look', () => {
  assert.equal(triage({ ...good, bio: good.bio + ' Guaranteed profit every week.' }, { documents: docs, now }).level, 'review');
  const soft = triage({ ...good, bio: good.bio + ' I do not give tips.' }, { documents: docs, now });
  assert.equal(soft.level, 'attention'); assert.match(texts(soft), /“tips”/);
});
test('links: shorteners and chat groups warn, plain https does not', () => {
  const t = triage({ ...good, evidence_links: ['https://bit.ly/abc', 'https://t.me/group'] }, { documents: docs, now });
  assert.equal(t.level, 'attention'); assert.match(texts(t), /shortened/); assert.match(texts(t), /chat group/);
});
test('SEBI: a malformed number or a link off sebi.gov.in warns, a good number asks for a register check', () => {
  const bad = triage({ ...good, sebi_registered: true, sebi_reg_number: '12345', sebi_verify_url: 'https://example.com/me' }, { documents: docs, now });
  assert.match(texts(bad), /usual form/); assert.match(texts(bad), /not sebi\.gov\.in/);
  const ok = triage({ ...good, sebi_registered: true, sebi_reg_number: 'INA000012345', sebi_verify_url: 'https://www.sebi.gov.in/x' }, { documents: docs, now });
  assert.equal(ok.level, 'clear'); assert.match(texts(ok), /Check INA000012345 on the SEBI register/);
});
test('shared phone or link, open reports and long waits show up', () => {
  const t = triage({ ...good, submitted_at: '2026-12-10T00:00:00Z' }, { documents: docs, sharedWith: 2, openReports: 1, earlierRejections: 1, now });
  assert.equal(t.level, 'review'); assert.match(texts(t), /2 other applications/); assert.match(texts(t), /1 open student report\b/); assert.match(texts(t), /Declined 1 time/); assert.match(texts(t), /Waiting 8 days/);
});
