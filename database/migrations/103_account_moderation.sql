-- The live decision is separate from the append-only admin audit.
ALTER TABLE ledgerline_accounts
  ADD COLUMN IF NOT EXISTS moderation_kind text,
  ADD COLUMN IF NOT EXISTS moderation_until timestamptz,
  ADD COLUMN IF NOT EXISTS moderation_changed_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='ledgerline_accounts'::regclass AND conname='ledgerline_moderation_valid') THEN
    ALTER TABLE ledgerline_accounts ADD CONSTRAINT ledgerline_moderation_valid CHECK (
      (moderation_kind IS NULL AND moderation_until IS NULL) OR
      (moderation_kind IS NOT NULL AND moderation_changed_at IS NOT NULL AND (
        (moderation_kind IN ('block','ban') AND moderation_until IS NULL) OR
        (moderation_kind='suspend' AND moderation_until IS NOT NULL AND moderation_until>moderation_changed_at)
      ))
    );
  END IF;
END $$;
