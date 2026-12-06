DO $rollback$
BEGIN
  LOCK TABLE trades IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM information_schema.columns WHERE table_schema=current_schema()
    AND table_name='trades' AND column_name='broker_details') THEN
    IF EXISTS (SELECT FROM trades WHERE broker_details IS NOT NULL) THEN
      RAISE EXCEPTION 'Broker details would be lost. Roll back the application while keeping this nullable column.';
    END IF;
    ALTER TABLE trades DROP COLUMN broker_details;
  END IF;
END
$rollback$;
