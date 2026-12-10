-- Publishing an exact address is opt-in; existing events stay private.
ALTER TABLE events ADD COLUMN IF NOT EXISTS venue_public boolean NOT NULL DEFAULT false;
ALTER TABLE events ADD COLUMN IF NOT EXISTS cover_image_version uuid;
CREATE TABLE IF NOT EXISTS event_cover_images (
  event_id uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 307200),
  thumbnail bytea NOT NULL CHECK (octet_length(thumbnail) BETWEEN 1 AND 16384)
);
