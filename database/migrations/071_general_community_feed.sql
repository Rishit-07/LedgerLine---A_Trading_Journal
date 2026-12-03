-- Explicitly published community content. This feed has no references to journals, trades, club posts, or private messages.
CREATE TABLE IF NOT EXISTS community_feed_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_uid text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('post', 'blog', 'question')),
  title text CHECK (title IS NULL OR char_length(btrim(title)) BETWEEN 1 AND 120),
  subtitle text CHECK (subtitle IS NULL OR char_length(btrim(subtitle)) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 16000),
  topic text CHECK (topic IS NULL OR char_length(btrim(topic)) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind='post' OR title IS NOT NULL),
  CHECK (kind='blog' OR subtitle IS NULL)
);
CREATE INDEX IF NOT EXISTS community_feed_posts_latest_idx ON community_feed_posts(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS community_feed_posts_author_idx ON community_feed_posts(author_uid,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS community_feed_posts_questions_idx ON community_feed_posts(created_at DESC,id DESC) WHERE kind='question';

CREATE TABLE IF NOT EXISTS community_feed_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES community_feed_posts(id) ON DELETE CASCADE,
  parent_id uuid,
  author_uid text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(post_id,id),
  CHECK (parent_id IS NULL OR parent_id<>id),
  FOREIGN KEY(post_id,parent_id) REFERENCES community_feed_replies(post_id,id) ON DELETE SET NULL (parent_id)
);
CREATE INDEX IF NOT EXISTS community_feed_replies_post_idx ON community_feed_replies(post_id,created_at,id);
CREATE INDEX IF NOT EXISTS community_feed_replies_author_idx ON community_feed_replies(author_uid);
CREATE INDEX IF NOT EXISTS community_feed_replies_parent_idx ON community_feed_replies(post_id,parent_id) WHERE parent_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS community_feed_likes (
  post_id uuid NOT NULL REFERENCES community_feed_posts(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  PRIMARY KEY(post_id,user_id)
);
CREATE INDEX IF NOT EXISTS community_feed_likes_user_idx ON community_feed_likes(user_id);

CREATE TABLE IF NOT EXISTS community_feed_saves (
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES community_feed_posts(id) ON DELETE CASCADE,
  PRIMARY KEY(user_id,post_id)
);
CREATE INDEX IF NOT EXISTS community_feed_saves_post_idx ON community_feed_saves(post_id);

CREATE TABLE IF NOT EXISTS community_feed_follows (
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  author_uid text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  CHECK (user_id<>author_uid),
  PRIMARY KEY(user_id,author_uid)
);
CREATE INDEX IF NOT EXISTS community_feed_follows_author_idx ON community_feed_follows(author_uid);

CREATE TABLE IF NOT EXISTS community_feed_media (
  post_id uuid PRIMARY KEY REFERENCES community_feed_posts(id) ON DELETE CASCADE,
  author_uid text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  media_type text NOT NULL,
  content bytea NOT NULL,
  CHECK ((media_type='image/jpeg' AND octet_length(content) BETWEEN 1 AND 2097152)
    OR (media_type IN ('video/mp4','video/webm') AND octet_length(content) BETWEEN 1 AND 3145728))
);
CREATE INDEX IF NOT EXISTS community_feed_media_author_idx ON community_feed_media(author_uid);
