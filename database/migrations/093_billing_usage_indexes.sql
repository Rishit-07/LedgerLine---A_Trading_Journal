-- Monthly quotas count only one account's recent activity. Existing replay usage
-- has no index; the mistakes PK orders by trade, not by time within an account.
-- Coach, AI tool runs, and MT import usage already have matching indexes.
CREATE INDEX IF NOT EXISTS billing_replay_usage_by_user_time
  ON billing_replay_usage (user_id, used_at);
CREATE INDEX IF NOT EXISTS mistakes_by_user_time
  ON mistakes (user_id, created_at);
