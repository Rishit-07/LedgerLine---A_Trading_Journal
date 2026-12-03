CREATE TABLE IF NOT EXISTS club_images (
  club_id uuid PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  uploaded_by text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 524288)
);
CREATE INDEX IF NOT EXISTS club_images_uploaded_by_idx ON club_images(uploaded_by);
REVOKE ALL ON club_images FROM PUBLIC;
