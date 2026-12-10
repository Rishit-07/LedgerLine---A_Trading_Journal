-- Events: a Luma-style section next to Clubs. Process only, no results or signals.
-- Times are stored in UTC (timestamptz). Pins are city level only: lat and lon come from a fixed city table,
-- never from a person. The venue and meeting link are private columns that only going guests and the team can read.
CREATE TABLE IF NOT EXISTS events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{2,79}$'),
  host_user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  host_club_id uuid REFERENCES clubs(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  about text NOT NULL DEFAULT '' CHECK (char_length(about) <= 4000),
  cover text NOT NULL DEFAULT 'minimal' CHECK (cover IN ('minimal','rose','lagoon','ember','fern','orchid')),
  format text NOT NULL CHECK (format IN ('in_person','online')),
  city text CHECK (city IS NULL OR char_length(city) <= 80),
  country text CHECK (country IS NULL OR country ~ '^[A-Z]{2}$'),
  lat numeric(7,4),
  lon numeric(7,4),
  venue_private text NOT NULL DEFAULT '' CHECK (char_length(venue_private) <= 300),
  meeting_url_private text NOT NULL DEFAULT '' CHECK (char_length(meeting_url_private) <= 500),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  tz text NOT NULL CHECK (char_length(tz) BETWEEN 1 AND 64),
  capacity integer CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 10000),
  require_approval boolean NOT NULL DEFAULT false,
  waitlist boolean NOT NULL DEFAULT true,
  show_guests boolean NOT NULL DEFAULT false,
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','club','unlisted')),
  status text NOT NULL DEFAULT 'live' CHECK (status IN ('live','cancelled')),
  cohost_can_invite boolean NOT NULL DEFAULT true,
  cohost_can_cancel boolean NOT NULL DEFAULT false,
  staff_see_list boolean NOT NULL DEFAULT false,
  host_calendar boolean NOT NULL DEFAULT false,
  host_google_event_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (format = 'online' OR city IS NOT NULL)
  -- A club-only event whose club is later deleted keeps host_club_id NULL: only its team can still open it.
);
CREATE INDEX IF NOT EXISTS events_by_visibility_start ON events (visibility, starts_at) WHERE status = 'live';
CREATE INDEX IF NOT EXISTS events_by_host ON events (host_user_id, starts_at);

CREATE TABLE IF NOT EXISTS event_roles (
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('host','co_host','checkin')),
  added_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS event_roles_one_host ON event_roles (event_id) WHERE role = 'host';

CREATE TABLE IF NOT EXISTS event_form_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  position smallint NOT NULL,
  type text NOT NULL CHECK (type IN ('short','long','choice','checkbox','link')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 200),
  options jsonb NOT NULL DEFAULT '[]',
  required boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS event_form_fields_by_event ON event_form_fields (event_id, position);

-- answers is a snapshot: [{ "id": field id, "label": question text then, "type": ..., "value": ... }].
-- Editing the form later never rewrites an answer someone already gave.
CREATE TABLE IF NOT EXISTS event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending','going','declined','cancelled','waitlisted','offered','checked_in')),
  answers jsonb NOT NULL DEFAULT '[]',
  google_event_id text,
  offer_expires_at timestamptz,
  checked_in_at timestamptz,
  decided_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);
CREATE INDEX IF NOT EXISTS event_registrations_by_status ON event_registrations (event_id, status);
CREATE INDEX IF NOT EXISTS event_registrations_by_user ON event_registrations (user_id, status);

-- The QR code carries only a random 128-bit token. token_hash finds the ticket; token_enc lets the owner see the same
-- code again (encrypted with FIELD_ENCRYPTION_KEY when it is set). short_code is the typed fallback at the door.
CREATE TABLE IF NOT EXISTS event_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL UNIQUE REFERENCES event_registrations(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,
  token_enc text NOT NULL,
  short_code text NOT NULL,
  used_at timestamptz,
  used_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, short_code)
);

CREATE TABLE IF NOT EXISTS event_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  sender_id text NOT NULL,
  audience text NOT NULL CHECK (audience IN ('going','waitlist','pending')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  recipients integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Optional Google Calendar link. The refresh token is encrypted and never sent to the browser.
CREATE TABLE IF NOT EXISTS event_google_tokens (
  user_id text PRIMARY KEY REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  refresh_token_enc text NOT NULL,
  connected_at timestamptz NOT NULL DEFAULT now()
);
