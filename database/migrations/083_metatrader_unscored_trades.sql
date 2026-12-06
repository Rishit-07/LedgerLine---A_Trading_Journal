-- Allow an unknown R only on a recognized MetaTrader import. Open trades must
-- still have no R, and other closed trades must still provide one.
DO $migration$
DECLARE old_name text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='trades'::regclass
             AND conname='trades_result_or_mt_import') THEN
    RETURN;
  END IF;

  SELECT conname INTO STRICT old_name
  FROM pg_constraint
  WHERE conrelid='trades'::regclass AND contype='c'
    AND regexp_replace(lower(pg_get_expr(conbin,conrelid)), '[()[:space:]]', '', 'g')
        = 'closed_atisnull=r_multipleisnull';

  -- The old constraint implies the new one, so existing rows already satisfy
  -- it. Avoid a table scan while holding the exclusive DDL lock.
  ALTER TABLE trades ADD CONSTRAINT trades_result_or_mt_import CHECK (
    CASE WHEN closed_at IS NULL THEN r_multiple IS NULL
         ELSE r_multiple IS NOT NULL OR coalesce(broker_ref ~ '^mt:(x|[0-9]{1,16}):[0-9]{1,32}$', false)
    END
  ) NOT VALID;
  EXECUTE format('ALTER TABLE trades DROP CONSTRAINT %I',old_name);
END
$migration$;
