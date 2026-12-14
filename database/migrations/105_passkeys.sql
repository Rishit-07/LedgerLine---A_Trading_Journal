-- Passkeys: sign in with the fingerprint, face or screen lock of a device the person already owns.
-- Only the public half of each key is stored, so a leaked database cannot be used to sign in.
CREATE TABLE IF NOT EXISTS passkeys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE CHECK (char_length(credential_id) BETWEEN 16 AND 1400),
  -- A random handle for this person, the same on all their passkeys. It is not their email or account id.
  user_handle text NOT NULL CHECK (char_length(user_handle) BETWEEN 16 AND 128),
  public_key bytea NOT NULL,
  counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports text[] NOT NULL DEFAULT '{}',
  device_type text,
  backed_up boolean NOT NULL DEFAULT false,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS passkeys_user_idx ON passkeys (user_id);

-- One-time challenges. A challenge is deleted the moment it is used, and expires after five minutes.
CREATE TABLE IF NOT EXISTS passkey_challenges (
  challenge text PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('register', 'login')),
  user_id text,
  user_handle text,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((purpose = 'register' AND user_id IS NOT NULL AND user_handle IS NOT NULL) OR (purpose = 'login' AND user_id IS NULL AND user_handle IS NULL))
);
CREATE INDEX IF NOT EXISTS passkey_challenges_expiry_idx ON passkey_challenges (expires_at);
