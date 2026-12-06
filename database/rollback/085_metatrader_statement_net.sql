DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid='user_profile'::regclass AND attname='mt_statement_net' AND NOT attisdropped)
    AND EXISTS (SELECT 1 FROM user_profile p WHERE to_jsonb(p)->>'mt_statement_net' IS NOT NULL)
  THEN
    RAISE EXCEPTION 'Saved MetaTrader statement data would be lost; export it before rolling back.';
  END IF;
END $$;
ALTER TABLE user_profile DROP COLUMN IF EXISTS mt_statement_net;
