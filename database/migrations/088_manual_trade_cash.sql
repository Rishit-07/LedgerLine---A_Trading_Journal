-- Net cash entered by the journal owner, not a broker statement or an R conversion.
ALTER TABLE trades ADD COLUMN manual_cash jsonb;
ALTER TABLE trades ADD CONSTRAINT trades_manual_cash_valid CHECK (
  manual_cash IS NULL OR coalesce(
    broker_ref IS NULL AND closed_at IS NOT NULL
    AND jsonb_typeof(manual_cash)='object'
    AND manual_cash->>'currency' ~ '^[A-Z]{3}$'
    AND CASE WHEN jsonb_typeof(manual_cash->'amount')='number'
      THEN abs((manual_cash->>'amount')::numeric) < 1000000000000 ELSE false END,
    false
  )
);
-- Keep the prior open-trade and MT rules; allow a real manually recorded
-- cash result to close a trade even when the original risk is unknown.
ALTER TABLE trades DROP CONSTRAINT trades_result_or_mt_import;
ALTER TABLE trades ADD CONSTRAINT trades_result_or_mt_import CHECK (
  CASE WHEN closed_at IS NULL THEN r_multiple IS NULL
       ELSE r_multiple IS NOT NULL OR manual_cash IS NOT NULL
         OR coalesce(broker_ref ~ '^mt:(x|[0-9]{1,16}):[0-9]{1,32}$',false)
  END
) NOT VALID;
