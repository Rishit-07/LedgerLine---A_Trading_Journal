-- Private broker-reported values distinct from the journal's R result.
ALTER TABLE trades ADD COLUMN IF NOT EXISTS broker_details jsonb;
