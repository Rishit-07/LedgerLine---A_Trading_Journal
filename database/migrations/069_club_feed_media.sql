CREATE TABLE IF NOT EXISTS club_banners (
  club_id uuid PRIMARY KEY REFERENCES clubs(id) ON DELETE CASCADE,
  uploaded_by text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 2097152)
);
CREATE INDEX IF NOT EXISTS club_banners_uploader_idx ON club_banners(uploaded_by);

CREATE TABLE IF NOT EXISTS club_post_details (
  post_id bigint PRIMARY KEY REFERENCES club_posts(id) ON DELETE CASCADE,
  uploaded_by text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  format text NOT NULL CHECK (format IN ('photo','video','article')),
  title text,
  media_type text,
  media_data bytea,
  CHECK (
    (format='article' AND title IS NOT NULL AND char_length(title) BETWEEN 1 AND 100
      AND media_type IS NULL AND media_data IS NULL)
    OR (format='photo' AND title IS NULL AND media_type IS NOT DISTINCT FROM 'image/jpeg'
      AND media_data IS NOT NULL AND octet_length(media_data) BETWEEN 1 AND 2097152)
    OR (format='video' AND title IS NULL AND media_type IS NOT NULL AND media_type IN ('video/mp4','video/webm')
      AND media_data IS NOT NULL AND octet_length(media_data) BETWEEN 1 AND 3145728)
  )
);
CREATE INDEX IF NOT EXISTS club_post_details_uploader_idx ON club_post_details(uploaded_by);
