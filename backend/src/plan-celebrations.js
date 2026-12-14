// Durable screen delivery; unrelated to notification preferences and does not change access or billing records.
export async function queuePlanCelebration(db, { userId, plan, kind, activeUntil, checkoutId = null }) {
  await db.query(
    `INSERT INTO plan_celebrations (user_id, plan, kind, active_until, checkout_id)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (checkout_id) DO NOTHING`,
    [userId, plan, kind, activeUntil, checkoutId],
  );
}

export async function claimPlanCelebration(db, userId, now = new Date()) {
  const { rows: [event] } = await db.query(
    `WITH candidate AS (
       SELECT e.id, e.kind, e.plan, e.active_until,
         CASE WHEN e.kind='paid' THEN json_build_object(
           'invoice_id', i.id::text, 'transaction_id', i.transaction_id,
           'paid_at', i.created_at, 'created_at', c.created_at, 'paid_until', c.paid_until,
           'plan', c.plan, 'months', c.months, 'price_usd_cents', c.price_usd_cents,
           'discounted', c.intro_months > 0, 'refunded', false
         ) END AS payment
       FROM plan_celebrations e
       LEFT JOIN report_checkouts c ON c.id=e.checkout_id AND c.user_id=e.user_id
       LEFT JOIN LATERAL (
         SELECT b.id, b.transaction_id, b.created_at
         FROM billing_invoices b
         WHERE b.checkout_id=c.id AND b.transaction_id NOT LIKE 'manual-%' AND b.amount_paise=c.price_usd_cents AND b.currency='USD'
         ORDER BY b.id DESC LIMIT 1
       ) i ON e.kind='paid'
       WHERE e.user_id=$1 AND e.claimed_at IS NULL AND e.active_until>$2
         AND (
           (e.plan='pro' AND EXISTS (
             SELECT 1 FROM report_subscriptions s WHERE s.user_id=e.user_id AND s.valid_until >= e.active_until
           ))
           OR (e.plan='mentor' AND EXISTS (
             SELECT 1 FROM mentor_entitlements m WHERE m.user_id=e.user_id AND m.active
               AND (m.expires_at IS NULL OR m.expires_at>=e.active_until)
           ))
         )
         AND (e.checkout_id IS NULL OR (
           (e.kind='credited' OR c.payment_state='paid') AND c.paid_until>$2
           AND NOT EXISTS (
             SELECT 1 FROM billing_refunds r WHERE r.checkout_id=c.id AND r.status<>'cancelled'
           )
         ))
         AND (e.kind<>'paid' OR i.id IS NOT NULL)
       ORDER BY e.id
       LIMIT 1 FOR UPDATE OF e SKIP LOCKED
     )
     UPDATE plan_celebrations e SET claimed_at=$2
     FROM candidate a
     WHERE e.id=a.id AND e.user_id=$1 AND e.claimed_at IS NULL
     RETURNING e.id::text, a.kind, a.plan, a.active_until AS "activeUntil", a.payment`,
    [userId, now],
  );
  if (!event) return null;
  const { payment, ...base } = event;
  return payment ? { ...base, payment } : base;
}
