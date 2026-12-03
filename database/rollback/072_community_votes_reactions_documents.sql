DROP TABLE IF EXISTS community_feed_reply_media, community_feed_reply_reactions, community_feed_post_reactions, community_feed_reply_votes, community_feed_post_votes;
DELETE FROM community_feed_media WHERE media_type='application/pdf';
ALTER TABLE community_feed_media DROP CONSTRAINT IF EXISTS community_feed_media_kind_check;
ALTER TABLE community_feed_media DROP COLUMN IF EXISTS file_name;
ALTER TABLE community_feed_media ADD CONSTRAINT community_feed_media_check CHECK ((media_type='image/jpeg' AND octet_length(content) BETWEEN 1 AND 2097152) OR (media_type IN ('video/mp4','video/webm') AND octet_length(content) BETWEEN 1 AND 3145728));
