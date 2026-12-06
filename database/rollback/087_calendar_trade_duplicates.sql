-- Removing the display annotation restores all original Calendar rows.
-- No trades or notes are deleted; reviewed duplicate links are discarded.
ALTER TABLE trades
  DROP CONSTRAINT IF EXISTS trades_calendar_duplicate_same_journal,
  DROP CONSTRAINT IF EXISTS trades_calendar_duplicate_not_self,
  DROP COLUMN IF EXISTS calendar_duplicate_of;
