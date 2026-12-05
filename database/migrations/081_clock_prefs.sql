-- Dashboard clock: the places, face and hour format a person chose. Empty means "use the defaults".
ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS clock_prefs jsonb NOT NULL DEFAULT '{}'::jsonb;
