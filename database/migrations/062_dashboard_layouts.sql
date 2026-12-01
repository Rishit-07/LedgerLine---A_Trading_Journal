-- Which widgets a person shows on their dashboard, in what order and size. The laptop and the phone keep separate layouts.
CREATE TABLE IF NOT EXISTS dashboard_layouts (
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  device text NOT NULL CHECK (device IN ('laptop','phone')),
  widgets jsonb NOT NULL,
  preset text NOT NULL DEFAULT 'custom' CHECK (char_length(preset) <= 20),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device)
);
