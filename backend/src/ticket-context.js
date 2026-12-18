// Everything an admin needs to help the person behind a support ticket, in one read-only bundle.
// Each section is fetched on its own and fails on its own, so a migration that has not been applied
// (or Firebase being unreachable) never hides the rest. Nothing here includes passwords, tokens, or message text from other tickets.
const safe = async (work, fallback = null) => { try { return await work(); } catch { return fallback; } };

export async function ticketContext(pool, auth, { userId, email }) {
  let uid = userId ?? null;
  let firebase = null;
  if (uid) firebase = await safe(() => auth.getUser(uid));
  else if (email) {
    firebase = await safe(() => auth.getUserByEmail(email));
    uid = firebase?.uid ?? null;
  }
  if (!uid) return { found: false };
  const one = (sql, params = [uid]) => safe(async () => (await pool.query(sql, params)).rows[0] ?? null);
  const many = (sql, params = [uid]) => safe(async () => (await pool.query(sql, params)).rows, []);
  const [recentTrades, account, pro, mentor, orders, counts, devices, batches, links, tickets, moderation, notes] = await Promise.all([
    many(`SELECT symbol, market, side, opened_at, closed_at, qty, entry, exit, (import_batch_id IS NOT NULL) AS imported FROM trades WHERE user_id=$1 ORDER BY opened_at DESC LIMIT 8`),
    one(`SELECT a.created_at, p.display_name, p.onboarded_at FROM ledgerline_accounts a LEFT JOIN user_profile p ON p.user_id=a.firebase_uid WHERE a.firebase_uid=$1`),
    one('SELECT plan, valid_until FROM report_subscriptions WHERE user_id=$1'),
    one('SELECT active, expires_at FROM mentor_entitlements WHERE user_id=$1 AND active ORDER BY expires_at DESC NULLS FIRST LIMIT 1'),
    many(`SELECT plan, method, months, price_usd_cents, payment_state, paid_until, created_at FROM report_checkouts WHERE user_id=$1 ORDER BY created_at DESC LIMIT 8`),
    one(`SELECT (SELECT count(*) FROM trades WHERE user_id=$1)::int AS trades,
                (SELECT max(created_at) FROM trades WHERE user_id=$1) AS last_trade,
                (SELECT count(*) FROM mt_links WHERE user_id=$1 AND revoked_at IS NULL)::int AS mt_links,
                (SELECT count(*) FROM ai_tool_runs WHERE user_id=$1 AND created_at>=date_trunc('month', now() AT TIME ZONE 'UTC'))::int AS ai_runs_month`),
    many(`SELECT id::text AS id, status, label, place, last_seen_at FROM device_sessions WHERE user_id=$1 ORDER BY last_seen_at DESC LIMIT 6`),
    many(`SELECT id::text AS id, source, filename, rows_total, rows_new, rows_skipped, created_at, undone_at FROM import_batches WHERE user_id=$1 ORDER BY created_at DESC LIMIT 6`),
    many(`SELECT id::text AS id, label, platform, created_at, last_seen_at FROM mt_links WHERE user_id=$1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 6`),
    many(`SELECT id::text, subject, topic, status, created_at FROM support_tickets WHERE user_id=$1 ORDER BY created_at DESC LIMIT 6`),
    one(`SELECT to_jsonb(a)->>'moderation_kind' AS kind, to_jsonb(a)->>'moderation_until' AS until FROM ledgerline_accounts a WHERE a.firebase_uid=$1`),
    one('SELECT count(*)::int AS n FROM admin_user_notes WHERE user_id=$1'),
  ]);
  const now = Date.now();
  const proActive = pro && new Date(pro.valid_until).getTime() > now;
  const mentorActive = mentor && (!mentor.expires_at || new Date(mentor.expires_at).getTime() > now);
  return {
    found: true, uid,
    account: {
      email: firebase?.email ?? email ?? null, name: account?.display_name ?? null, createdAt: account?.created_at ?? null,
      onboarded: account ? account.onboarded_at != null : null, verified: firebase ? firebase.emailVerified === true : null,
      disabled: firebase ? firebase.disabled === true : null, lastSignIn: firebase?.metadata?.lastSignInTime ?? null,
      restriction: moderation?.kind ? { kind: moderation.kind, until: moderation.until } : null,
      notes: notes?.n ?? 0,
    },
    plan: mentorActive ? 'mentor' : proActive ? 'pro' : 'free',
    planUntil: mentorActive ? mentor.expires_at : proActive ? pro.valid_until : null,
    orders, recentTrades, usage: counts, devices, imports: batches, mtLinks: links,
    otherTickets: tickets.filter((t) => t.status !== undefined),
  };
}
