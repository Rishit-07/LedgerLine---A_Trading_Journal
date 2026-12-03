import { send } from './http.js';

export function createDashboardTourHandler(pool, authenticate) {
  return async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    try {
      // Claim atomically across refreshes, concurrent tabs and devices. Only the
      // authenticated, onboarded account can claim its own first Dashboard visit.
      const { rowCount } = await pool.query(`UPDATE ledgerline_accounts a
        SET dashboard_tour_pending=false
        WHERE a.firebase_uid=$1 AND a.dashboard_tour_pending
          AND EXISTS(SELECT 1 FROM user_profile p WHERE p.user_id=a.firebase_uid AND p.onboarded_at IS NOT NULL)
        RETURNING a.firebase_uid`, [claims.uid]);
      return send(response, 200, { show: rowCount === 1 });
    } catch (error) {
      // The dashboard must still work before the additive migration is deployed.
      if (error?.code === '42703') return send(response, 200, { show: false });
      return send(response, 503, { error: 'Dashboard guide unavailable.' });
    }
  };
}
