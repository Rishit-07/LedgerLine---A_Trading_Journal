-- Existing accounts do not get onboarding retroactively. New sign-ups are eligible once.
ALTER TABLE ledgerline_accounts ADD COLUMN IF NOT EXISTS dashboard_tour_pending boolean NOT NULL DEFAULT false;
ALTER TABLE ledgerline_accounts ALTER COLUMN dashboard_tour_pending SET DEFAULT true;
