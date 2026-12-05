import test from 'node:test';
import assert from 'node:assert/strict';
import { groupResources, mentorWeek, studentNext } from '../src/features/mentorship/workflow.js';

const at = (hours) => new Date(Date.UTC(2026, 11, 5, hours)).toISOString();
test('mentor brief prioritizes oldest pending submissions and the nearest future session', () => {
  const oldest = { status: 'submitted', submitted_at: at(9) };
  const newer = { status: 'submitted', submitted_at: at(10) };
  const reviewed = { status: 'reviewed', submitted_at: at(8) };
  const session = { starts_at: at(15) };
  const brief = mentorWeek({
    assignments: [{ submissions: [newer, reviewed] }, { submissions: [oldest] }],
    sessions: [{ starts_at: at(17) }, { starts_at: at(11) }, session, { starts_at: 'invalid' }],
  }, +new Date(at(12)));
  assert.deepEqual(brief.reviews.map(row => row.submission), [oldest, newer]);
  assert.equal(brief.nextSession, session);
  assert.deepEqual(mentorWeek({ assignments: [], sessions: [] }), { reviews: [], nextSession: undefined });
});

test('student next steps omit completed work and prioritize dated assignments', () => {
  const earliest = { due_at: at(11) };
  const latest = { created_at: at(20) };
  const next = studentNext({
    assignments: [{ due_at: null }, { status: 'submitted', due_at: at(8) }, { status: 'reviewed', due_at: at(9) }, { due_at: at(16) }, earliest],
    feedback: [latest, { created_at: at(12) }],
  });
  assert.equal(next.nextAssignment, earliest);
  assert.equal(next.latestFeedback, latest);
  assert.deepEqual(studentNext({ assignments: [], feedback: [] }), { nextAssignment: undefined, latestFeedback: undefined });
});

test('resource grouping always keeps published resources, with source ordering', () => {
  const a = { folder: 'Checklists' }, b = { folder: 'Recordings' }, c = { folder: 'Checklists' };
  assert.deepEqual([...groupResources([a, b, c])], [['Checklists', [a, c]], ['Recordings', [b]]]);
});
