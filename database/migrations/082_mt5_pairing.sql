-- Pair within ten minutes without exposing the long-lived bridge token to the browser.
ALTER TABLE mt_links
  ADD COLUMN IF NOT EXISTS paired_at timestamptz,
  ADD COLUMN IF NOT EXISTS first_trade_imported_at timestamptz;

CREATE TABLE IF NOT EXISTS mt5_pairing_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL UNIQUE REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 40),
  code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS mt5_pairing_codes_expiry ON mt5_pairing_codes (expires_at);

-- A shared counter across API processes. Keys are hashed and windows expire automatically for enforcement.
CREATE TABLE IF NOT EXISTS mt5_pairing_limits (
  scope text NOT NULL CHECK (scope IN ('issue_account','issue_ip','redeem_ip','redeem_account')),
  subject_hash text NOT NULL CHECK (subject_hash ~ '^[a-f0-9]{64}$'),
  hits integer NOT NULL CHECK (hits > 0),
  resets_at timestamptz NOT NULL,
  PRIMARY KEY (scope, subject_hash)
);
CREATE INDEX IF NOT EXISTS mt5_pairing_limits_expiry ON mt5_pairing_limits (resets_at);
