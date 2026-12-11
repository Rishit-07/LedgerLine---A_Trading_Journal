-- Agenda, resource links and a recap for an event, and which events belong to one repeating series. Separate tables so older code keeps working before this is applied.
CREATE TABLE IF NOT EXISTS event_details (
  event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  agenda text NOT NULL DEFAULT '' CHECK (char_length(agenda) <= 2000),
  resources jsonb NOT NULL DEFAULT '[]'::jsonb,
  recap text NOT NULL DEFAULT '' CHECK (char_length(recap) <= 1500),
  recap_at timestamptz
);
CREATE TABLE IF NOT EXISTS event_series (
  event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  series_id uuid NOT NULL
);
CREATE INDEX IF NOT EXISTS event_series_idx ON event_series (series_id);
