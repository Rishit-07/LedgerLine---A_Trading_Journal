-- NULL keeps established accounts out of first-run onboarding.
ALTER TABLE ledgerline_accounts ADD COLUMN IF NOT EXISTS workspace_tours_seen text[];
-- Preserve eligibility for accounts already offered onboarding but not yet through Dashboard.
UPDATE ledgerline_accounts SET workspace_tours_seen='{}'::text[]
  WHERE workspace_tours_seen IS NULL AND dashboard_tour_pending;
ALTER TABLE ledgerline_accounts ALTER COLUMN workspace_tours_seen SET DEFAULT '{}'::text[];
