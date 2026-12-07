CREATE TABLE IF NOT EXISTS streak_daily_quest_credits (
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  day date NOT NULL,
  quest_key text NOT NULL CHECK (quest_key IN ('ruleChecks','note','mood')),
  PRIMARY KEY (user_id, day, quest_key)
);
