CREATE TABLE IF NOT EXISTS club_post_likes (
  topic_id bigint NOT NULL REFERENCES club_posts(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES ledgerline_accounts(firebase_uid) ON DELETE CASCADE,
  PRIMARY KEY (topic_id, user_id)
);
