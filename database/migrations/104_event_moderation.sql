-- Reviews are private, and evidence survives when the host deletes the event.
ALTER TABLE events ADD COLUMN IF NOT EXISTS excluded_from_discovery boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS event_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid REFERENCES events(id) ON DELETE SET NULL,
  reporter_id text REFERENCES ledgerline_accounts(firebase_uid) ON DELETE SET NULL,
  event_title text NOT NULL,
  category text NOT NULL CHECK (category IN ('spam','misleading','harassment','other')),
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','dismissed','resolved')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS event_reports_one_open_per_member
  ON event_reports (event_id, reporter_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS event_reports_queue
  ON event_reports (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS event_reports_event_idx ON event_reports (event_id);
CREATE INDEX IF NOT EXISTS event_reports_reporter_idx ON event_reports (reporter_id);

REVOKE ALL ON event_reports FROM PUBLIC;
