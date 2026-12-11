-- Saved events, post-event feedback and follows for hosts and clubs. Each table is independent, and the app still works if one is missing.
CREATE TABLE IF NOT EXISTS event_saves (
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX IF NOT EXISTS event_saves_user_idx ON event_saves (user_id, created_at DESC);

-- One short rating per checked-in guest. Comments are shown to the host without names.
CREATE TABLE IF NOT EXISTS event_feedback (
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

-- A person follows either a host (by account) or a club (by club id), never both in one row.
CREATE TABLE IF NOT EXISTS event_follows (
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  host_user_id text REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  club_id uuid REFERENCES clubs(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((host_user_id IS NULL) <> (club_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS event_follows_host_idx ON event_follows (user_id, host_user_id) WHERE host_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS event_follows_club_idx ON event_follows (user_id, club_id) WHERE club_id IS NOT NULL;
