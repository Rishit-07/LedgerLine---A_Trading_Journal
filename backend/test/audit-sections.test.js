import test from 'node:test';
import assert from 'node:assert/strict';
import { AUDIT_SECTIONS } from '../src/admin-users.js';

test('no audit action belongs to two sections', () => {
  const probes = ['user_grant', 'user_end_plan', 'user_end_device', 'user_revoke_sessions', 'user_note', 'user_suspend', 'ticket_reply', 'billing_refund_sent'];
  for (const action of probes) {
    const hits = Object.entries(AUDIT_SECTIONS).filter(([, list]) => list.some((p) => p.endsWith('%') ? action.startsWith(p.slice(0, -1)) : action === p));
    assert.equal(hits.length, 1, action + ' -> ' + hits.map(([k]) => k));
  }
});
