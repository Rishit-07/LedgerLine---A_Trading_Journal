-- One row per signed-in viewer per day, so a host can see how many people looked at the event and how many of them registered.
-- Counts only: no page content, no tracking outside the event page. Team members are not counted.
CREATE TABLE IF NOT EXISTS event_views (
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  day date NOT NULL DEFAULT current_date,
  PRIMARY KEY (event_id, user_id, day)
);
