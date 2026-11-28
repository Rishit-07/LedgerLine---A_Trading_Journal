-- Reward vouchers: earned by reaching a journaling-streak badge, claimed before they expire for one month of Pro.
CREATE TABLE IF NOT EXISTS reward_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  badge_key text NOT NULL,
  reward text NOT NULL DEFAULT 'pro_month' CHECK (reward IN ('pro_month')),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  claimed_at timestamptz,
  pro_until timestamptz,
  UNIQUE (user_id, badge_key)
);
CREATE INDEX IF NOT EXISTS reward_vouchers_user ON reward_vouchers (user_id);
CREATE INDEX IF NOT EXISTS reward_vouchers_open ON reward_vouchers (expires_at) WHERE claimed_at IS NULL;
