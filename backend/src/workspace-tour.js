import { workspaceGuides } from '../../src/config/workspace-guides.js';
import { readJson, send } from './http.js';

export function createWorkspaceTourHandler(pool, authenticate, isAdmin = () => false) {
  return async (request, response) => {
    const claims = await authenticate(request,response);
    if (!claims) return;
    const { data, error } = await readJson(request, 512);
    const path = data?.page;
    if (error || typeof path !== 'string' || !Object.hasOwn(workspaceGuides, path)) {
      return send(response, error ?? 400, { error:'Choose a valid guide page.' });
    }
    const adminPage=path==='/admin'||path.startsWith('/admin/');
    const admin=isAdmin(claims);
    if (adminPage&&!admin) return send(response,404,{error:'Guide unavailable.'});
    try {
      // PostgreSQL rechecks the predicate on the latest row for concurrent claims.
      // Two devices cannot claim the same page; different pages append without losing either.
      const { rowCount }=await pool.query(`UPDATE ledgerline_accounts a
        SET workspace_tours_seen=array_append(a.workspace_tours_seen,$2)
        WHERE a.firebase_uid=$1 AND a.workspace_tours_seen IS NOT NULL
          AND NOT ($2=ANY(a.workspace_tours_seen))
          AND ($3::boolean OR EXISTS(SELECT 1 FROM user_profile p WHERE p.user_id=a.firebase_uid AND p.onboarded_at IS NOT NULL))`,
        [claims.uid,path,adminPage&&admin]);
      return send(response,200,{ show:rowCount===1 });
    } catch (e) {
      if (e?.code==='42703') return send(response,200,{ show:false });
      return send(response,503,{ error:'Page guide unavailable.' });
    }
  };
}
