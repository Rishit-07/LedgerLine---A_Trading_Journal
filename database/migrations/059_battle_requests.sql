-- A streak battle now starts as a request that the friend accepts (or declines), instead of starting on its own.
ALTER TABLE streak_battles DROP CONSTRAINT IF EXISTS streak_battles_status_check;
ALTER TABLE streak_battles ADD CONSTRAINT streak_battles_status_check CHECK (status IN ('pending','active','completed','ended','declined'));
DROP INDEX IF EXISTS streak_battles_live_pair;
CREATE UNIQUE INDEX streak_battles_live_pair ON streak_battles
  (least(challenger_id, opponent_id), greatest(challenger_id, opponent_id)) WHERE status IN ('pending','active');
