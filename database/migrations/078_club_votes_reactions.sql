-- Up and down votes, and four reactions, on club discussions and their replies.
CREATE TABLE IF NOT EXISTS club_post_votes (
  topic_id bigint NOT NULL REFERENCES club_posts(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY (topic_id, user_id)
);
CREATE TABLE IF NOT EXISTS club_reply_votes (
  reply_id bigint NOT NULL REFERENCES club_replies(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  value smallint NOT NULL CHECK (value IN (-1, 1)),
  PRIMARY KEY (reply_id, user_id)
);
CREATE TABLE IF NOT EXISTS club_post_reactions (
  topic_id bigint NOT NULL REFERENCES club_posts(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('helpful','insightful','well_said','agree')),
  PRIMARY KEY (topic_id, user_id, reaction)
);
CREATE TABLE IF NOT EXISTS club_reply_reactions (
  reply_id bigint NOT NULL REFERENCES club_replies(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('helpful','insightful','well_said','agree')),
  PRIMARY KEY (reply_id, user_id, reaction)
);
-- Existing likes become upvotes so no one loses a like.
INSERT INTO club_post_votes(topic_id, user_id, value)
SELECT topic_id, user_id, 1 FROM club_post_likes ON CONFLICT DO NOTHING;
