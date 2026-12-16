import test from 'node:test';
import assert from 'node:assert/strict';
import { moderateReportedAccount } from '../src/report-account-moderation.js';

test('report restrictions are audited and only the active restriction from that report can be revoked', async () => {
  let account = { moderation_kind: null, stamp: null, active: false }, counter = 0;
  const audit = [];
  const q = async (sql, args) => {
    if (sql.includes('FOR UPDATE')) return [account];
    if (sql.startsWith('SELECT 1')) {
      return audit.some(a => a.action === 'report_account_restricted' && a.detail.source === args[1] &&
        a.detail.reportId === args[2] && a.detail.stamp === args[3]) ? [1] : [];
    }
    if (sql.startsWith('UPDATE')) {
      account = { moderation_kind: args[1], stamp: String(++counter), active: !!args[1] };
      return [account];
    }
    audit.push({ action: args[1], detail: JSON.parse(args[3]) });
    return [];
  };
  const base = { source: 'chat', id: '11', uid: 'member', actor: 'reviewer', reason: 'Repeated harassment' };
  const apply = (action, extra) => moderateReportedAccount(q, { ...base, action, ...extra });
  const rejects = (promise, code) => assert.rejects(promise, e => e.status === code);
  await rejects(apply('account_suspend', { days: 0 }), 400);
  await rejects(apply('account_ban', { uid:'reviewer' }), 400);
  await apply('account_suspend', { days: 7 });
  assert.equal(account.moderation_kind, 'suspend');
  await rejects(apply('account_ban'), 409);
  await rejects(apply('account_revoke', { id: '12' }), 409);
  await apply('account_revoke');
  assert.equal(account.moderation_kind, null);
  assert.deepEqual(audit.map(row => row.action), ['report_account_restricted', 'report_account_restriction_revoked']);
  await apply('account_ban');
  account.stamp = '999';
  await rejects(apply('account_revoke'), 409);
  assert.equal(account.moderation_kind, 'ban');
});
