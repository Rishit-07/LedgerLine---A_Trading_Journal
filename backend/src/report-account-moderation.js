import { moderationChange } from './account-moderation.js';

const actions = ['account_ban', 'account_suspend', 'account_remove', 'account_revoke'];
export const reportAccessAction = (action) => actions.includes(action);
const fail = (status, message) => Object.assign(new Error(message), { status });

/** Run within the report transaction. The account row serializes independent admin decisions. */
export async function moderateReportedAccount(q, { source, id, uid, actor, action, days, reason }) {
  const explanation = typeof reason === 'string' ? reason.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '';
  if (explanation.length < 5 || explanation.length > 500) throw fail(400, 'Enter a reason of 5 to 500 characters.');
  if (!uid) throw fail(404, 'No account is attached to this report.');
  if (uid === actor) throw fail(400, 'You cannot restrict your own admin account.');
  const [row] = await q(`SELECT moderation_kind, extract(epoch FROM moderation_changed_at)::text AS stamp,
    (moderation_kind <> 'suspend' OR moderation_until > clock_timestamp()) AS active
    FROM ledgerline_accounts WHERE firebase_uid=$1 FOR UPDATE`, [uid]);
  if (!row) throw fail(404, 'Reported account not found.');
  const revoke = action === 'account_revoke';
  if (revoke) {
    const [decision] = await q(`SELECT 1 FROM admin_audit_log WHERE target=$1 AND action='report_account_restricted'
      AND detail->>'source'=$2 AND detail->>'reportId'=$3 AND detail->>'stamp'=$4 LIMIT 1`, [uid, source, String(id), row.stamp]);
    if (!decision || !row.moderation_kind || !row.active) throw fail(409, 'No active restriction from this report remains. A newer or independent decision cannot be lifted here.');
  } else if (row.moderation_kind && row.active) {
    throw fail(409, 'This account already has an active restriction. Review it on the account before applying another.');
  }
  const change = moderationChange(revoke ? 'restore_access' : action === 'account_suspend' ? 'suspend' : 'ban', days, new Date());
  if (!change) throw fail(400, 'Choose a suspension of 1 to 365 whole days.');
  const [updated] = await q(`UPDATE ledgerline_accounts SET moderation_kind=$2,moderation_until=$3,moderation_changed_at=clock_timestamp()
    WHERE firebase_uid=$1 RETURNING extract(epoch FROM moderation_changed_at)::text AS stamp`, [uid, change.kind, change.until]);
  await q('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)',
    [actor, revoke ? 'report_account_restriction_revoked' : 'report_account_restricted', uid,
      JSON.stringify({ source, reportId: String(id), action, reason: explanation, stamp: updated.stamp, previousStamp: row.stamp })]);
  return { ok: true };
}
