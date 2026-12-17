import { send } from './http.js';
import { available } from './two-step.js';
import { reviewerIdentity } from './mentor-verification.js';

// Existing workspace tour storage, with a reserved key that is not a route.
export const twoStepWelcomeEligibleSql = `
  a.workspace_tours_seen IS NOT NULL
  AND NOT ('account:two-step-welcome' = ANY(a.workspace_tours_seen))
  AND a.created_at >= now() - interval '30 days'
  AND NOT EXISTS (SELECT 1 FROM user_totp m WHERE m.user_id=a.firebase_uid AND m.enabled_at IS NOT NULL)
`;

export const supportsTwoStepWelcome = (claims) => available() && !reviewerIdentity(claims);

export function createTwoStepWelcomeHandler(pool, authenticate, supports = supportsTwoStepWelcome) {
  return async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    if (!supports(claims)) return send(response, 200, { show: false });
    try {
      const { rowCount } = await pool.query(`
        UPDATE ledgerline_accounts a
        SET workspace_tours_seen=array_append(a.workspace_tours_seen,'account:two-step-welcome')
        WHERE a.firebase_uid=$1 AND ${twoStepWelcomeEligibleSql}
          AND NOT a.dashboard_tour_pending
          AND EXISTS (SELECT 1 FROM user_profile p WHERE p.user_id=a.firebase_uid AND p.onboarded_at IS NOT NULL)
        RETURNING 1
      `, [claims.uid]);
      return send(response, 200, { show: rowCount === 1 });
    } catch {
      return send(response, 503, { error: 'The two-step setup reminder is unavailable.' });
    }
  };
}
