-- A plan grant and its one-time welcome are recorded in the same transaction.
CREATE TABLE IF NOT EXISTS plan_celebrations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('pro', 'mentor')),
  kind text NOT NULL CHECK (kind IN ('paid', 'grant', 'credited')),
  checkout_id uuid UNIQUE REFERENCES report_checkouts(id) ON DELETE CASCADE,
  active_until timestamptz NOT NULL,
  claimed_at timestamptz,
  CHECK ((kind = 'grant') = (checkout_id IS NULL))
);
CREATE INDEX IF NOT EXISTS plan_celebrations_pending_user ON plan_celebrations (user_id, id) WHERE claimed_at IS NULL;
CREATE INDEX IF NOT EXISTS plan_celebrations_user ON plan_celebrations (user_id);
REVOKE ALL ON plan_celebrations FROM PUBLIC;
