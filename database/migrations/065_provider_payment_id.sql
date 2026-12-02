-- NOWPayments identifies a payment by its own id, separate from the invoice we opened. Keeping it lets the sweep re-check an open order.
ALTER TABLE report_checkouts ADD COLUMN IF NOT EXISTS provider_payment_id text;
CREATE INDEX IF NOT EXISTS report_checkouts_provider_payment ON report_checkouts (provider_payment_id) WHERE provider_payment_id IS NOT NULL;
