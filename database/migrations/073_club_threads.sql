-- Club discussions use the same thread system as the general feed (votes, reactions, nested replies, attachments).
-- A post with a club_id is visible only to that club's members. Existing club discussions are copied in once; the old rows stay untouched.
ALTER TABLE community_feed_posts ADD COLUMN IF NOT EXISTS club_id uuid REFERENCES clubs(id) ON DELETE CASCADE;
ALTER TABLE community_feed_posts ADD COLUMN IF NOT EXISTS legacy_club_post_id bigint UNIQUE;
ALTER TABLE community_feed_replies ADD COLUMN IF NOT EXISTS legacy_club_reply_id bigint UNIQUE;
CREATE INDEX IF NOT EXISTS community_feed_posts_club_idx ON community_feed_posts(club_id,created_at DESC,id DESC) WHERE club_id IS NOT NULL;

INSERT INTO community_feed_posts(author_uid,kind,title,body,created_at,club_id,legacy_club_post_id)
SELECT p.author_id, CASE WHEN d.format='article' THEN 'blog' ELSE 'post' END, CASE WHEN d.format='article' THEN d.title END,
  btrim(p.body), p.created_at, p.club_id, p.id
FROM club_posts p LEFT JOIN club_post_details d ON d.post_id=p.id
WHERE p.kind='discussion' AND char_length(btrim(p.body)) BETWEEN 1 AND 16000
  AND (d.format IS DISTINCT FROM 'article' OR char_length(btrim(coalesce(d.title,''))) BETWEEN 1 AND 120)
  AND EXISTS(SELECT 1 FROM ledgerline_accounts a WHERE a.firebase_uid=p.author_id)
ON CONFLICT (legacy_club_post_id) DO NOTHING;

INSERT INTO community_feed_replies(post_id,author_uid,body,created_at,legacy_club_reply_id)
SELECT f.id, r.user_id, btrim(r.body), r.created_at, r.id
FROM club_replies r JOIN community_feed_posts f ON f.legacy_club_post_id=r.topic_id
WHERE char_length(btrim(r.body)) BETWEEN 1 AND 2000 AND EXISTS(SELECT 1 FROM ledgerline_accounts a WHERE a.firebase_uid=r.user_id)
ON CONFLICT (legacy_club_reply_id) DO NOTHING;

INSERT INTO community_feed_post_votes(post_id,user_id,value)
SELECT f.id, l.user_id, 1 FROM club_post_likes l JOIN community_feed_posts f ON f.legacy_club_post_id=l.topic_id
ON CONFLICT DO NOTHING;

INSERT INTO community_feed_media(post_id,author_uid,media_type,content)
SELECT f.id, d.uploaded_by, d.media_type, d.media_data
FROM club_post_details d JOIN community_feed_posts f ON f.legacy_club_post_id=d.post_id
WHERE d.format IN ('photo','video') AND d.media_data IS NOT NULL AND EXISTS(SELECT 1 FROM ledgerline_accounts a WHERE a.firebase_uid=d.uploaded_by)
ON CONFLICT (post_id) DO NOTHING;
