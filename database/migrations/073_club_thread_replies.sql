-- Optional details preserve compatibility with existing top-level club replies.
CREATE TABLE IF NOT EXISTS club_reply_details (
  reply_id bigint PRIMARY KEY REFERENCES club_replies(id) ON DELETE CASCADE,
  parent_id bigint REFERENCES club_replies(id) ON DELETE SET NULL,
  uploaded_by text REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  media_type text,
  file_name text CHECK (file_name IS NULL OR char_length(file_name) BETWEEN 1 AND 120),
  content bytea,
  CHECK (parent_id IS DISTINCT FROM reply_id),
  CHECK (
    (media_type IS NULL AND content IS NULL AND file_name IS NULL AND uploaded_by IS NULL)
    OR (media_type IS NOT NULL AND content IS NOT NULL AND uploaded_by IS NOT NULL AND (
      (media_type='image/jpeg' AND file_name IS NULL AND octet_length(content) BETWEEN 1 AND 2097152)
      OR (media_type='application/pdf' AND file_name IS NOT NULL AND octet_length(content) BETWEEN 1 AND 3145728)
    ))
  )
);
CREATE INDEX IF NOT EXISTS club_reply_details_parent_idx ON club_reply_details(parent_id);
CREATE INDEX IF NOT EXISTS club_reply_details_uploader_idx ON club_reply_details(uploaded_by);
CREATE INDEX IF NOT EXISTS club_reply_topic_user_idx ON club_replies(topic_id,user_id);
