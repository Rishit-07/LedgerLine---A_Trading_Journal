DELETE FROM community_feed_posts WHERE club_id IS NOT NULL;
DROP INDEX IF EXISTS community_feed_posts_club_idx;
ALTER TABLE community_feed_replies DROP COLUMN IF EXISTS legacy_club_reply_id;
ALTER TABLE community_feed_posts DROP COLUMN IF EXISTS legacy_club_post_id, DROP COLUMN IF EXISTS club_id;
