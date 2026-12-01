CREATE INDEX IF NOT EXISTS ledgerline_accounts_created_uid_idx ON ledgerline_accounts (created_at DESC, firebase_uid);
CREATE INDEX IF NOT EXISTS report_subscriptions_expiration_idx ON report_subscriptions (valid_until, user_id);
CREATE INDEX IF NOT EXISTS trades_recent_opened_idx ON trades (opened_at);
CREATE INDEX IF NOT EXISTS ai_tool_runs_recent_created_idx ON ai_tool_runs (created_at);
CREATE INDEX IF NOT EXISTS report_checkouts_recent_idx ON report_checkouts (created_at DESC);
CREATE INDEX IF NOT EXISTS report_checkouts_account_recent_idx ON report_checkouts (user_id, created_at DESC);
