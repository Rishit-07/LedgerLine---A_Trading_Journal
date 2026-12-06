-- Imported trades now belong to a broker account and to an import batch, so one account's trades can be filtered,
-- one import can be undone, and a report for somebody else's account is visible before it is saved.
CREATE TABLE IF NOT EXISTS broker_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  platform text NOT NULL DEFAULT 'mt5' CHECK (platform IN ('mt4','mt5','unknown')),
  login text NOT NULL CHECK (login = 'unknown' OR login ~ '^[0-9]{1,16}$'),
  server text CHECK (char_length(server) <= 80),
  broker_name text CHECK (char_length(broker_name) <= 80),
  account_label text CHECK (char_length(account_label) <= 60),
  currency text CHECK (currency ~ '^[A-Z]{3}$'),
  kind text NOT NULL DEFAULT 'unknown' CHECK (kind IN ('live','demo','prop','unknown')),
  server_utc_offset_minutes integer CHECK (server_utc_offset_minutes BETWEEN -840 AND 840),
  created_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  UNIQUE (user_id, login)
);
CREATE TABLE IF NOT EXISTS import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  broker_account_id uuid REFERENCES broker_accounts(id) ON DELETE SET NULL,
  link_id uuid REFERENCES mt_links(id) ON DELETE SET NULL,
  source text NOT NULL CHECK (source IN ('report','live')),
  filename text CHECK (char_length(filename) <= 120),
  rows_total integer NOT NULL DEFAULT 0,
  rows_new integer NOT NULL DEFAULT 0,
  rows_skipped integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);
CREATE INDEX IF NOT EXISTS import_batches_user ON import_batches (user_id, created_at DESC);
-- A live-sync connection is tied to the one account it first reports, so a token cannot quietly feed a different account.
ALTER TABLE mt_links ADD COLUMN IF NOT EXISTS account_login text CHECK (account_login ~ '^[0-9]{1,16}$');
ALTER TABLE trades ADD COLUMN IF NOT EXISTS broker_account_id uuid REFERENCES broker_accounts(id) ON DELETE SET NULL;
ALTER TABLE trades ADD COLUMN IF NOT EXISTS import_batch_id uuid REFERENCES import_batches(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS trades_account ON trades (user_id, broker_account_id) WHERE broker_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS trades_batch ON trades (import_batch_id) WHERE import_batch_id IS NOT NULL;

-- Existing imported trades: one account per account number found in the stored reference (mt:<account>:<position>).
-- A reference with no account number goes to an "unknown" account, so nothing is lost or guessed.
INSERT INTO broker_accounts (user_id, login)
SELECT DISTINCT i.user_id, CASE WHEN split_part(i.ref,':',2) ~ '^[0-9]{1,16}$' THEN split_part(i.ref,':',2) ELSE 'unknown' END
FROM mt_imported i JOIN trades t ON t.user_id=i.user_id AND t.id=i.trade_id
WHERE i.ref LIKE 'mt:%'
ON CONFLICT (user_id, login) DO NOTHING;
UPDATE trades t SET broker_account_id = a.id
FROM mt_imported i JOIN broker_accounts a ON a.user_id=i.user_id
  AND a.login = CASE WHEN split_part(i.ref,':',2) ~ '^[0-9]{1,16}$' THEN split_part(i.ref,':',2) ELSE 'unknown' END
WHERE i.trade_id=t.id AND i.user_id=t.user_id AND i.ref LIKE 'mt:%' AND t.broker_account_id IS NULL;
