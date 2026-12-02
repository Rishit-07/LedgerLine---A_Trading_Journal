DROP INDEX IF EXISTS report_checkouts_provider_payment;
ALTER TABLE report_checkouts DROP COLUMN IF EXISTS provider_payment_id;
