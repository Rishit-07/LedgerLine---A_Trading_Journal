-- Do not remove or invent R for imported history during rollback. Deploy the
-- previous API before rolling back; restore the old rule only if it still fits.
DO $rollback$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='trades'::regclass
                 AND conname='trades_result_or_mt_import') THEN
    RETURN;
  END IF;

  ALTER TABLE trades ADD CONSTRAINT trades_open_result_consistent
    CHECK ((closed_at IS NULL) = (r_multiple IS NULL));
  ALTER TABLE trades DROP CONSTRAINT trades_result_or_mt_import;
END
$rollback$;
