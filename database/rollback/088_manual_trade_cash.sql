-- Do not discard amounts a journal owner has already entered.
DO $rollback$
BEGIN
  IF EXISTS (SELECT 1 FROM trades t WHERE to_jsonb(t)->>'manual_cash' IS NOT NULL) THEN
    RAISE EXCEPTION 'Manual cash is saved. Do not drop it without an export and explicit approval.';
  END IF;
  ALTER TABLE trades DROP CONSTRAINT IF EXISTS trades_result_or_mt_import;
  ALTER TABLE trades ADD CONSTRAINT trades_result_or_mt_import CHECK (
    CASE WHEN closed_at IS NULL THEN r_multiple IS NULL ELSE r_multiple IS NOT NULL
      OR coalesce(broker_ref ~ '^mt:(x|[0-9]{1,16}):[0-9]{1,32}$',false) END
  ) NOT VALID;
  ALTER TABLE trades DROP COLUMN IF EXISTS manual_cash;
END $rollback$;
