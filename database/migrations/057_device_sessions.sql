-- Signed-in devices. Each browser that signs in gets one row, so a person can see where they are signed in and end any of them.
-- With "approve new devices" on (and two-step sign-in on), a new device waits as 'pending' until an already signed-in device approves it.
CREATE TABLE IF NOT EXISTS device_sessions (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','denied','revoked')),
  label text NOT NULL CHECK (char_length(label) <= 80),
  place text CHECK (place IS NULL OR char_length(place) <= 80),
  ip_hint text CHECK (ip_hint IS NULL OR char_length(ip_hint) <= 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS device_sessions_user ON device_sessions (user_id, last_seen_at DESC);
CREATE TABLE IF NOT EXISTS security_settings (
  user_id text PRIMARY KEY REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  approve_new_devices boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
