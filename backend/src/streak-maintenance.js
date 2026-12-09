import { createStreakStore } from './streak-store.js';

export async function runStreakMaintenance(pool, now = new Date()) {
  const { recomputeStreak, listBattles } = createStreakStore(pool, () => now);
  const { rows: due } = await pool.query(`
    SELECT p.user_id FROM user_profile p LEFT JOIN streak_state s USING (user_id)
    WHERE p.onboarded_at IS NOT NULL AND (
      (s.updated_at IS NULL AND EXISTS (SELECT FROM trades t WHERE t.user_id=p.user_id)) OR
      (s.current>0 AND (s.updated_at AT TIME ZONE p.timezone)::date < ($1::timestamptz AT TIME ZONE p.timezone)::date)
    ) ORDER BY s.updated_at NULLS FIRST, p.user_id LIMIT 100
  `, [now]);
  for (const { user_id: uid } of due) {
    try { await recomputeStreak(uid); }
    catch (error) { console.error('Scheduled streak update failed (' + (error.code ?? 'unknown') + ').'); }
  }
  const { rows: expiredBattles } = await pool.query(`
    SELECT DISTINCT challenger_id FROM streak_battles
    WHERE status='active' AND started_on + length_days + 2 <= ($1::timestamptz AT TIME ZONE 'UTC')::date LIMIT 100
  `, [now]);
  for (const { challenger_id: uid } of expiredBattles) {
    try { await listBattles(uid); }
    catch (error) { console.error('Scheduled battle update failed (' + (error.code ?? 'unknown') + ').'); }
  }
}
