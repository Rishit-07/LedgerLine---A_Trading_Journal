-- A reviewed copy can stay in Trade History while Calendar counts the original once.
-- Keep the annotation scoped to the same journal. If the original is removed,
-- the remaining copy becomes visible in Calendar again instead of disappearing.
ALTER TABLE trades ADD COLUMN calendar_duplicate_of bigint;
ALTER TABLE trades
  ADD CONSTRAINT trades_calendar_duplicate_same_journal
  FOREIGN KEY (user_id, calendar_duplicate_of) REFERENCES trades(user_id,id)
  ON DELETE SET NULL (calendar_duplicate_of),
  ADD CONSTRAINT trades_calendar_duplicate_not_self CHECK (calendar_duplicate_of IS NULL OR calendar_duplicate_of <> id);
CREATE INDEX trades_calendar_duplicate_target ON trades(user_id, calendar_duplicate_of) WHERE calendar_duplicate_of IS NOT NULL;
