-- One nudge per friend per day, and who gave up a battle.
CREATE TABLE IF NOT EXISTS streak_nudges (
  from_user text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  to_user text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  day date NOT NULL,
  PRIMARY KEY (from_user, to_user, day)
);
ALTER TABLE streak_battles ADD COLUMN IF NOT EXISTS forfeited_by text REFERENCES ledgerline_accounts(firebase_uid) ON DELETE SET NULL;
