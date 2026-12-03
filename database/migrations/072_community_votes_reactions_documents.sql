-- Reddit-style threads on the general Community feed: up/down votes and reactions on posts and replies,
-- PDF documents on posts, and one image or PDF on a reply. Existing likes become upvotes.
DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='community_feed_media'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%media_type%'
  LOOP EXECUTE format('ALTER TABLE community_feed_media DROP CONSTRAINT %I', c); END LOOP;
END $$;
ALTER TABLE community_feed_media ADD COLUMN IF NOT EXISTS file_name text CHECK (file_name IS NULL OR char_length(file_name) BETWEEN 1 AND 120);
ALTER TABLE community_feed_media ADD CONSTRAINT community_feed_media_kind_check CHECK (
  (media_type='image/jpeg' AND octet_length(content) BETWEEN 1 AND 2097152)
  OR (media_type IN ('video/mp4','video/webm') AND octet_length(content) BETWEEN 1 AND 3145728)
  OR (media_type='application/pdf' AND file_name IS NOT NULL AND octet_length(content) BETWEEN 1 AND 3145728));

CREATE TABLE IF NOT EXISTS community_feed_post_votes (
  post_id uuid NOT NULL REFERENCES community_feed_posts(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY(post_id,user_id)
);
CREATE TABLE IF NOT EXISTS community_feed_reply_votes (
  reply_id uuid NOT NULL REFERENCES community_feed_replies(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY(reply_id,user_id)
);
CREATE TABLE IF NOT EXISTS community_feed_post_reactions (
  post_id uuid NOT NULL REFERENCES community_feed_posts(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('helpful','insightful','well_said','agree')),
  PRIMARY KEY(post_id,user_id,reaction)
);
CREATE TABLE IF NOT EXISTS community_feed_reply_reactions (
  reply_id uuid NOT NULL REFERENCES community_feed_replies(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('helpful','insightful','well_said','agree')),
  PRIMARY KEY(reply_id,user_id,reaction)
);
CREATE TABLE IF NOT EXISTS community_feed_reply_media (
  reply_id uuid PRIMARY KEY REFERENCES community_feed_replies(id) ON DELETE CASCADE,
  author_uid text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  media_type text NOT NULL,
  file_name text CHECK (file_name IS NULL OR char_length(file_name) BETWEEN 1 AND 120),
  content bytea NOT NULL,
  CHECK ((media_type='image/jpeg' AND octet_length(content) BETWEEN 1 AND 2097152)
    OR (media_type='application/pdf' AND file_name IS NOT NULL AND octet_length(content) BETWEEN 1 AND 3145728))
);
CREATE INDEX IF NOT EXISTS community_feed_reply_media_author_idx ON community_feed_reply_media(author_uid);
INSERT INTO community_feed_post_votes(post_id,user_id,value) SELECT post_id,user_id,1 FROM community_feed_likes ON CONFLICT DO NOTHING;
