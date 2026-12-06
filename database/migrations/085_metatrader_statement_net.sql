-- Private statement-level cash metadata. No existing trades are changed.
ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS mt_statement_net jsonb;
