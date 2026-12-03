CREATE TABLE IF NOT EXISTS club_presence_preferences (
  user_id text PRIMARY KEY REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE
);
REVOKE ALL ON club_presence_preferences FROM PUBLIC;
