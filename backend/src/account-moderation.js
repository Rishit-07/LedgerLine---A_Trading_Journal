const SOCIAL_POST = new Set([
  '/api/chat', '/api/clubs', '/api/clubs/presence', '/api/spaces', '/api/community-feed',
  '/api/events', '/api/mentorship', '/api/mentor-tools', '/api/streak/share',
]);
export const MODERATION_ACTIONS = new Set(['block','suspend','ban','restore_access']);
export const activeModerationView = row => row?.kind ? {kind:row.kind,until:row.until??null,noticeId:row.changedAt??null} : null;

// Use the account's primary-key lookup that auth already performs. JSON projection
// lets old schemas keep operating during rollout; new admin writes require the migration.
export async function moderationAccount(db, uid, { includeMfa = false } = {}) {
  const {rows} = await db.query(`SELECT
    CASE WHEN data->>'moderation_kind'='suspend' AND (data->>'moderation_until')::timestamptz<=statement_timestamp()
      THEN NULL ELSE data->>'moderation_kind' END AS kind,
    data->>'moderation_until' AS until,data->>'moderation_changed_at' AS "changedAt",
    data ? 'moderation_kind' AS available
    ${includeMfa ? ', (SELECT enabled_at FROM user_totp WHERE user_id=$1) AS "mfaEnrolledAt"' : ''}
    FROM (SELECT to_jsonb(a) AS data FROM ledgerline_accounts a WHERE firebase_uid=$1) account`,[uid]);
  return rows[0]??null;
}

export function moderationDenial(row, method, target, {skipSecondStep=false,mfa=false}={}) {
  const state=activeModerationView(row);
  if(!state)return null;
  const url=new URL(target,'http://localhost');
  // An enrolled account can still finish MFA so the notice is shown after verifying identity.
  if (state.kind!=='block' && skipSecondStep && !mfa && url.pathname==='/api/mfa/verify') return null;
  const socialWrite=!['GET','HEAD','OPTIONS'].includes(method) &&
    (SOCIAL_POST.has(url.pathname)||/^\/api\/streak\/(friends|battles)(?:\/|$)/.test(url.pathname) ||
     (url.pathname==='/api/workspace' && ['people','portfolio'].includes(url.searchParams.get('page'))));
  if (state.kind==='block'&&!socialWrite) return null;
  return {reason:'account_restricted',notice:state,error:state.kind==='ban'?'Your Ledgerline access has been banned.':
    state.kind==='suspend'?'Your Ledgerline access is suspended temporarily.':'Community interactions are restricted for this account.'};
}

export function moderationChange(action, days, at) {
  if(!MODERATION_ACTIONS.has(action))return null;
  if(action==='suspend'&&(!Number.isInteger(days)||days<1||days>365))return null;
  return {kind:action==='restore_access'?null:action,until:action==='suspend'?new Date(at.getTime()+days*86_400_000):null};
}
