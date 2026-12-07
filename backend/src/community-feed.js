import { cleanFileName, clubJsonLimit, clubMediaQuota, prepareClubUploads } from './club-uploads.js';
import { createRateLimiter } from './guard.js';
import { readJson, send } from './http.js';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const hashtagPattern='(?<![[:alnum:]_#])#([[:alnum:]_]{1,50})(?![[:alnum:]_])';
const hashtagSource="normalize(concat_ws(' ', p.title,p.subtitle,p.body))";
const hashtagScan=`regexp_matches(regexp_replace(${hashtagSource}, '(?<![[:alnum:]_@])(https?://|www[.])[^[:space:]<>"'']+', ' ', 'gi'), '${hashtagPattern}', 'g')`;
const supported = new Set(['latest', 'following', 'popular', 'unanswered', 'saved', 'mine']);
const kinds = new Set(['post', 'blog', 'question']);
const reactions = new Set(['helpful', 'insightful', 'well_said', 'agree']);
const PAGE_SIZE = 20;
const REPLY_SIZE = 30;
const MAX_PAGE = 500;
const POST_LIMIT = 30;
const REPLY_LIMIT = 120;

function requireField(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
function idOf(value, label = 'post') {
  requireField(typeof value === 'string' && uuid.test(value), 'Choose a valid ' + label + '.');
  return value;
}
function pageOf(value) {
  if (value === null || value === undefined) return 1;
  const page = Number(value);
  requireField(/^\d{1,3}$/.test(value) && Number.isInteger(page) && page >= 1 && page <= MAX_PAGE, 'Choose a valid page.');
  return page;
}
function text(value, cap, label, required = false) {
  requireField(value === null || value === undefined || (typeof value === 'string' && value.length <= cap && !value.includes('\0')), label + ' is too long or invalid.');
  const trimmed = typeof value === 'string' ? value.trim() : '';
  requireField(!required || trimmed.length > 0, 'Enter ' + label.toLowerCase() + '.');
  return trimmed || null;
}

const usedBytes = social => social
  ? `SELECT (coalesce((SELECT sum(octet_length(content)) FROM community_feed_media WHERE author_uid=$1),0)
      + coalesce((SELECT sum(octet_length(content)) FROM community_feed_reply_media WHERE author_uid=$1),0)) AS bytes`
  : 'SELECT coalesce(sum(octet_length(content)),0) AS bytes FROM community_feed_media WHERE author_uid=$1';

export function communityFeedStore(query) {
  let capabilities;
  function ready() {
    return capabilities ??= query(`WITH requirements AS (
      SELECT rel, permission, is_media FROM (VALUES
        (to_regclass('community_feed_posts'), ARRAY['SELECT','INSERT','DELETE'], false),
        (to_regclass('community_feed_replies'), ARRAY['SELECT','INSERT','DELETE'], false),
        (to_regclass('community_feed_likes'), ARRAY['SELECT','INSERT','DELETE'], false),
        (to_regclass('community_feed_saves'), ARRAY['SELECT','INSERT','DELETE'], false),
        (to_regclass('community_feed_follows'), ARRAY['SELECT','INSERT','DELETE'], false),
        (to_regclass('community_feed_media'), ARRAY['SELECT','INSERT'], true)
      ) t(rel, grants, is_media) CROSS JOIN LATERAL unnest(grants) p(permission)
    ), social AS (
      SELECT coalesce(bool_and(coalesce(has_table_privilege(rel,permission),false)),false) AS ok FROM (VALUES
        (to_regclass('community_feed_post_votes')),(to_regclass('community_feed_reply_votes')),(to_regclass('community_feed_post_reactions')),
        (to_regclass('community_feed_reply_reactions')),(to_regclass('community_feed_reply_media'))
      ) t(rel) CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p(permission)
      WHERE rel IS NOT NULL
    )
    SELECT bool_and(coalesce(has_table_privilege(rel,permission),false)) FILTER(WHERE NOT is_media) AS available,
      bool_and(coalesce(has_table_privilege(rel,permission),false)) FILTER(WHERE is_media) AS "mediaEnabled",
      (SELECT ok FROM social) AND to_regclass('community_feed_reply_media') IS NOT NULL AND to_regclass('community_feed_post_reactions') IS NOT NULL AND to_regclass('community_feed_reply_reactions') IS NOT NULL AND to_regclass('community_feed_post_votes') IS NOT NULL AND to_regclass('community_feed_reply_votes') IS NOT NULL AS "socialEnabled"
    FROM requirements`, []).then(([row]) => ({ available: row?.available === true, mediaEnabled: row?.available === true && row?.mediaEnabled === true, socialEnabled: row?.available === true && row?.socialEnabled === true }));
  }

  async function viewerProfile(uid, includeAvatar = true) {
    const [viewer] = await query(`SELECT user_id AS uid, coalesce(nullif(display_name,''),'Member') AS name,
      ${includeAvatar ? "encode(profile_picture,'base64')" : 'NULL::text'} AS avatar
      FROM user_profile WHERE user_id=$1 AND onboarded_at IS NOT NULL`, [uid]);
    requireField(viewer, 'Finish setting up your account to open Community.', 403);
    return viewer;
  }

  function selectPost(mediaEnabled, tail = '', social = false) {
    return `SELECT p.id::text, p.kind, p.title, p.subtitle, p.body, p.topic, p.created_at AS "createdAt",
      p.author_uid AS "authorUid", coalesce(nullif(a.display_name,''),'Member') AS author, encode(a.profile_picture,'base64') AS avatar, portfolio.slug::text AS "portfolioSlug",
      EXISTS(SELECT 1 FROM community_feed_likes l WHERE l.post_id=p.id AND l.user_id=$1) AS liked,
      EXISTS(SELECT 1 FROM community_feed_saves s WHERE s.post_id=p.id AND s.user_id=$1) AS saved,
      EXISTS(SELECT 1 FROM community_feed_follows f WHERE f.user_id=$1 AND f.author_uid=p.author_uid) AS following,
      (SELECT count(*)::int FROM community_feed_likes l WHERE l.post_id=p.id) AS likes,
      (SELECT count(*)::int FROM community_feed_replies r WHERE r.post_id=p.id) AS "replyCount",
      ${social ? `coalesce((SELECT sum(v.value) FROM community_feed_post_votes v WHERE v.post_id=p.id),0)::int AS score,
      coalesce((SELECT v.value FROM community_feed_post_votes v WHERE v.post_id=p.id AND v.user_id=$1),0)::int AS "myVote",
      coalesce((SELECT jsonb_object_agg(x.reaction,x.n) FROM (SELECT reaction,count(*)::int n FROM community_feed_post_reactions WHERE post_id=p.id GROUP BY reaction) x),'{}'::jsonb) AS reactions,
      coalesce((SELECT array_agg(reaction) FROM community_feed_post_reactions WHERE post_id=p.id AND user_id=$1),'{}'::text[]) AS "myReactions",` : '0 AS score,'}
      ${mediaEnabled ? 'm.media_type' : 'NULL::text'} AS "mediaType", ${mediaEnabled && social ? 'm.file_name' : 'NULL::text'} AS "fileName", p.author_uid=$1 AS you
      FROM community_feed_posts p JOIN user_profile a ON a.user_id=p.author_uid AND a.onboarded_at IS NOT NULL
      LEFT JOIN portfolios portfolio ON portfolio.user_id=p.author_uid AND portfolio.visibility='public'
      ${mediaEnabled ? 'LEFT JOIN community_feed_media m ON m.post_id=p.id' : ''} ${tail}`;
  }

  async function list(uid, { filter = 'latest', page = 1, tag = null } = {}) {
    requireField(supported.has(filter), 'Choose a valid Community feed filter.');
    if(tag!==null){
      requireField(filter==='popular'&&typeof tag==='string'&&/^[\p{L}\p{N}_]{1,50}$/u.test(tag.normalize('NFC')), 'Choose a valid Popular hashtag.');
      tag=tag.normalize('NFC');
    }
    page = pageOf(page);
    const viewer = await viewerProfile(uid);
    const state = await ready();
    if (!state.available) return { ...state, viewer, posts: [], page, hasMore: false };
    // `ready()` is cached; expose only what the client needs.
    const where = {
      mine: 'p.author_uid=$1',
      following: 'EXISTS(SELECT 1 FROM community_feed_follows f WHERE f.user_id=$1 AND f.author_uid=p.author_uid)',
      saved: 'EXISTS(SELECT 1 FROM community_feed_saves s WHERE s.user_id=$1 AND s.post_id=p.id)',
      unanswered: "p.kind='question' AND NOT EXISTS(SELECT 1 FROM community_feed_replies r WHERE r.post_id=p.id)",
    }[filter] || 'true';
    const rank = filter === 'popular' ? 'score DESC, likes DESC, "replyCount" DESC,' : '';
    // Score only the visible window for ordinary lists. Popular needs the aggregate to choose its first page.
    const tagWhere=tag===null?'':` AND EXISTS(SELECT 1 FROM ${hashtagScan} AS matches(m) WHERE lower(m[1])=lower($4))`;
    const tail = `WHERE ${where}${tagWhere} ORDER BY ${rank} p.created_at DESC,p.id DESC LIMIT $2 OFFSET $3`;
    const posts = await query(selectPost(state.mediaEnabled, tail, state.socialEnabled), [uid, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE, ...(tag===null?[]:[tag])]);
    const hashtags=filter==='popular'&&page===1?await query(`SELECT lower(m[1]) AS tag,count(DISTINCT p.id)::int AS count
      FROM community_feed_posts p JOIN user_profile a ON a.user_id=p.author_uid AND a.onboarded_at IS NOT NULL
      CROSS JOIN LATERAL ${hashtagScan} AS matches(m)
      GROUP BY lower(m[1]) ORDER BY count DESC, tag LIMIT 24`,[]):[];
    return { ...state, viewer, participated: await hasParticipated(uid), ...(filter==='popular'&&page===1?{hashtags}:{}), posts: posts.slice(0, PAGE_SIZE), page, hasMore: posts.length > PAGE_SIZE && page < MAX_PAGE };
  }

  async function hasParticipated(uid){
    const [row]=await query(`SELECT EXISTS(SELECT 1 FROM community_feed_posts WHERE author_uid=$1)
      OR EXISTS(SELECT 1 FROM community_feed_replies WHERE author_uid=$1) AS participated`,[uid]);
    return Boolean(row?.participated);
  }

  async function thread(uid, id, replyPage) {
    idOf(id);
    replyPage = pageOf(replyPage);
    await viewerProfile(uid, false);
    const { available, mediaEnabled, socialEnabled } = await ready();
    if (!available) return { available, post: null, replies: [], replyPage, hasMoreReplies: false };
    const [post] = await query(selectPost(mediaEnabled, 'WHERE p.id=$2', socialEnabled), [uid, id]);
    requireField(post, 'This post is unavailable.', 404);
    const rows = await query(`SELECT r.id::text,r.parent_id::text AS "parentId",r.body,r.created_at AS "createdAt",
      r.author_uid AS "authorUid",coalesce(nullif(a.display_name,''),'Member') AS author,
      encode(a.profile_picture,'base64') AS avatar,r.author_uid=$1 AS you, portfolio.slug::text AS "portfolioSlug",
      ${socialEnabled ? `coalesce((SELECT sum(v.value) FROM community_feed_reply_votes v WHERE v.reply_id=r.id),0)::int AS score,
      coalesce((SELECT v.value FROM community_feed_reply_votes v WHERE v.reply_id=r.id AND v.user_id=$1),0)::int AS "myVote",
      coalesce((SELECT jsonb_object_agg(x.reaction,x.n) FROM (SELECT reaction,count(*)::int n FROM community_feed_reply_reactions WHERE reply_id=r.id GROUP BY reaction) x),'{}'::jsonb) AS reactions,
      coalesce((SELECT array_agg(reaction) FROM community_feed_reply_reactions WHERE reply_id=r.id AND user_id=$1),'{}'::text[]) AS "myReactions",
      rm.media_type AS "mediaType",rm.file_name AS "fileName"` : `0 AS score,NULL::text AS "mediaType",NULL::text AS "fileName"`}
      FROM community_feed_replies r JOIN user_profile a ON a.user_id=r.author_uid AND a.onboarded_at IS NOT NULL
      LEFT JOIN portfolios portfolio ON portfolio.user_id=r.author_uid AND portfolio.visibility='public'
      ${socialEnabled ? 'LEFT JOIN community_feed_reply_media rm ON rm.reply_id=r.id' : ''}
      WHERE r.post_id=$2 ORDER BY r.created_at,r.id LIMIT $3 OFFSET $4`, [uid, id, REPLY_SIZE + 1, (replyPage - 1) * REPLY_SIZE]);
    return { post, socialEnabled, mediaEnabled, replyEditingEnabled:true, participated: await hasParticipated(uid), replies: rows.slice(0, REPLY_SIZE), replyPage, hasMoreReplies: rows.length > REPLY_SIZE && replyPage < MAX_PAGE };
  }

  async function media(uid, id) {
    idOf(id);
    await viewerProfile(uid, false);
    const { mediaEnabled } = await ready();
    requireField(mediaEnabled, 'This attachment is unavailable.', 404);
    const { socialEnabled } = await ready();
    const [result] = await query(`SELECT m.media_type AS type,${socialEnabled ? 'm.file_name' : 'NULL::text'} AS "fileName",encode(m.content,'base64') AS data
      FROM community_feed_media m JOIN community_feed_posts p ON p.id=m.post_id
      JOIN user_profile a ON a.user_id=p.author_uid AND a.onboarded_at IS NOT NULL WHERE m.post_id=$1`, [id]);
    requireField(result, 'This attachment is unavailable.', 404);
    return result;
  }

  async function replyMedia(uid, id) {
    idOf(id, 'reply');
    await viewerProfile(uid, false);
    const { socialEnabled } = await ready();
    requireField(socialEnabled, 'This attachment is unavailable.', 404);
    const [result] = await query(`SELECT m.media_type AS type,m.file_name AS "fileName",encode(m.content,'base64') AS data
      FROM community_feed_reply_media m JOIN community_feed_replies r ON r.id=m.reply_id
      JOIN user_profile a ON a.user_id=r.author_uid AND a.onboarded_at IS NOT NULL WHERE m.reply_id=$1`, [id]);
    requireField(result, 'This attachment is unavailable.', 404);
    return result;
  }

  async function existsPost(id) {
    const [post] = await query(`SELECT 1 FROM community_feed_posts p
      JOIN user_profile a ON a.user_id=p.author_uid AND a.onboarded_at IS NOT NULL WHERE p.id=$1`, [id]);
    requireField(post, 'This post is unavailable.', 404);
  }

  async function change(uid, input) {
    await viewerProfile(uid, false);
    const state = await ready();
    requireField(state.available, 'The Community feed is not available yet.', 409);
    const action = input.action;
    if (action === 'publish') {
      requireField(kinds.has(input.kind), 'Choose a post, blog, or question.');
      const kind = input.kind;
      const title = text(input.title, 120, 'Title', kind !== 'post');
      const subtitle = text(input.subtitle, 200, 'Subtitle');
      const body = text(input.body, kind === 'blog' ? 16000 : 4000, 'Body', true);
      const topic = text(input.topic, 40, 'Topic');
      requireField(!subtitle || kind === 'blog', 'A subtitle is available only for blogs.');
      const hasMedia = input.media !== null && input.media !== undefined;
      let file;
      // Rate/shape/account checks precede this work; media shares the same trusted sanitizer as Clubs.
      if (hasMedia) {
        requireField(state.mediaEnabled, 'Community media is not available yet.', 409);
        requireField(kind !== 'question' && (input.mediaKind === 'photo' || (kind === 'post' && ['video', 'document'].includes(input.mediaKind) && (input.mediaKind === 'video' || state.socialEnabled))), 'Choose a supported attachment for this post.');
        ({ media: file } = await prepareClubUploads({ action: 'discussion', format: input.mediaKind, media: input.media },uid));
        if (input.mediaKind === 'document') file.name = cleanFileName(input.fileName);
      } else requireField(input.mediaKind == null, 'Choose an attachment, or remove its format.');
      await query("SELECT pg_advisory_xact_lock(hashtextextended('community-feed-publish:'||$1,0))", [uid]);
      const [recent] = await query("SELECT count(*)::int AS n FROM community_feed_posts WHERE author_uid=$1 AND created_at>now()-interval '24 hours'", [uid]);
      requireField(recent.n < POST_LIMIT, 'You have reached the daily Community post limit.', 429);
      if (file) {
        const [used] = await query(usedBytes(state.socialEnabled), [uid]);
        requireField(Number(used.bytes) + file.bytes.length <= clubMediaQuota, 'Your Community media limit is 30 MB. Remove an older attachment by deleting its post.', 413);
      }
      const [{ id }] = await query(`INSERT INTO community_feed_posts(author_uid,kind,title,subtitle,body,topic) VALUES($1,$2,$3,$4,$5,$6)
        RETURNING id::text`, [uid, kind, title, subtitle, body, topic]);
      if (file) {
        if (state.socialEnabled) await query('INSERT INTO community_feed_media(post_id,author_uid,media_type,content,file_name) VALUES($1,$2,$3,$4,$5)', [id, uid, file.type, file.bytes, file.name ?? null]);
        else await query('INSERT INTO community_feed_media(post_id,author_uid,media_type,content) VALUES($1,$2,$3,$4)', [id, uid, file.type, file.bytes]);
      }
      return { ok: true, id };
    }
    if (action === 'follow') {
      const author = input.authorUid;
      requireField(typeof author === 'string' && author.length > 0 && author.length <= 128 && !author.includes('\0') && author !== uid, 'Choose another Community author.');
      requireField(typeof input.enabled === 'boolean', 'Choose whether to follow this author.');
      const clubId=input.clubId;
      if(clubId!=null){
        requireField(typeof clubId==='string'&&uuid.test(clubId),'Choose a club.');
        const [shared]=await query(`SELECT 1 FROM club_members viewer
          JOIN club_members target ON target.club_id=viewer.club_id AND target.user_id=$2
          JOIN user_profile u ON u.user_id=target.user_id AND u.onboarded_at IS NOT NULL
          WHERE viewer.club_id=$3 AND viewer.user_id=$1`,[uid,author,clubId]);
        requireField(shared,'Only members of this club can follow one another here.',403);
      }
      if (input.enabled && clubId==null) {
        // General Community follows require intentional publication in that feed.
        const [target] = await query(`SELECT 1 FROM user_profile u WHERE u.user_id=$1 AND u.onboarded_at IS NOT NULL
          AND (EXISTS(SELECT 1 FROM community_feed_posts WHERE author_uid=u.user_id)
          OR EXISTS(SELECT 1 FROM community_feed_replies r JOIN community_feed_posts p ON p.id=r.post_id
            JOIN user_profile owner ON owner.user_id=p.author_uid AND owner.onboarded_at IS NOT NULL
            WHERE r.author_uid=u.user_id))`, [author]);
        requireField(target, 'This Community author is unavailable.', 404);
      }
      if(input.enabled) {
        await query('INSERT INTO community_feed_follows(user_id,author_uid) VALUES($1,$2) ON CONFLICT DO NOTHING', [uid, author]);
      } else await query('DELETE FROM community_feed_follows WHERE user_id=$1 AND author_uid=$2', [uid, author]);
      return { ok: true };
    }

    if (action === 'vote' || action === 'react') {
      requireField(state.socialEnabled, 'Votes and reactions are not available yet.', 409);
      requireField(input.target === 'post' || input.target === 'reply', 'Choose a post or a reply.');
      const id = idOf(input.id, input.target);
      if (input.target === 'post') await existsPost(id);
      else {
        const [row] = await query(`SELECT 1 FROM community_feed_replies r JOIN community_feed_posts p ON p.id=r.post_id
          JOIN user_profile a ON a.user_id=r.author_uid AND a.onboarded_at IS NOT NULL WHERE r.id=$1`, [id]);
        requireField(row, 'This reply is unavailable.', 404);
      }
      const post = input.target === 'post';
      if (action === 'vote') {
        requireField([-1, 0, 1].includes(input.value), 'Choose a vote.');
        const table = post ? 'community_feed_post_votes' : 'community_feed_reply_votes', key = post ? 'post_id' : 'reply_id';
        if (input.value === 0) await query(`DELETE FROM ${table} WHERE ${key}=$1 AND user_id=$2`, [id, uid]);
        else await query(`INSERT INTO ${table}(${key},user_id,value) VALUES($1,$2,$3) ON CONFLICT(${key},user_id) DO UPDATE SET value=EXCLUDED.value`, [id, uid, input.value]);
        return { ok: true, id };
      }
      requireField(reactions.has(input.reaction) && typeof input.enabled === 'boolean', 'Choose a reaction.');
      const table = post ? 'community_feed_post_reactions' : 'community_feed_reply_reactions', key = post ? 'post_id' : 'reply_id';
      if (input.enabled) await query(`INSERT INTO ${table}(${key},user_id,reaction) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [id, uid, input.reaction]);
      else await query(`DELETE FROM ${table} WHERE ${key}=$1 AND user_id=$2 AND reaction=$3`, [id, uid, input.reaction]);
      return { ok: true, id };
    }

    requireField(['reply','like','save','delete_post','delete_reply','edit_reply'].includes(action), 'Choose a valid Community action.');
    const id = idOf(input.id, ['delete_reply','edit_reply'].includes(action) ? 'reply' : 'post');
    if (action === 'edit_reply') {
      const body = text(input.body, 2000, 'Reply', true);
      const [owned] = await query('SELECT 1 FROM community_feed_replies WHERE id=$1 AND author_uid=$2 FOR UPDATE',[id,uid]);
      requireField(owned,'This reply is unavailable or does not belong to you.',404);
      const [updated] = await query(`UPDATE community_feed_replies SET body=$3 WHERE id=$1 AND author_uid=$2
        AND created_at + interval '15 minutes' > clock_timestamp() RETURNING id`,[id,uid,body]);
      requireField(updated,'The 15-minute editing window has closed.',409);
      return { ok:true,id };
    }
    if (action === 'delete_post' || action === 'delete_reply') {
      const target = action === 'delete_post' ? 'community_feed_posts' : 'community_feed_replies';
      const [removed] = await query(`DELETE FROM ${target} WHERE id=$1 AND author_uid=$2 RETURNING id`, [id, uid]);
      requireField(removed, 'This item is unavailable or does not belong to you.', 404);
      return { ok: true, id };
    }
    await existsPost(id);
    if (action === 'reply') {
      const body = text(input.body, 2000, 'Reply', true);
      const parent = input.parentId == null ? null : idOf(input.parentId, 'parent reply');
      if (parent) {
        const [row] = await query('SELECT 1 FROM community_feed_replies WHERE post_id=$1 AND id=$2', [id, parent]);
        requireField(row, 'This reply does not belong to this post.', 404);
      }
      await query("SELECT pg_advisory_xact_lock(hashtextextended('community-feed-reply:'||$1,0))", [uid]);
      const [recent] = await query("SELECT count(*)::int AS n FROM community_feed_replies WHERE author_uid=$1 AND created_at>now()-interval '24 hours'", [uid]);
      requireField(recent.n < REPLY_LIMIT, 'You have reached the daily Community reply limit.', 429);
      let file;
      if (input.media !== null && input.media !== undefined) {
        requireField(state.socialEnabled && state.mediaEnabled, 'Reply attachments are not available yet.', 409);
        requireField(['photo', 'document'].includes(input.mediaKind), 'Choose an image or a PDF.');
        ({ media: file } = await prepareClubUploads({ action: 'discussion', format: input.mediaKind, media: input.media },uid));
        if (input.mediaKind === 'document') file.name = cleanFileName(input.fileName);
        const [used] = await query(usedBytes(true), [uid]);
        requireField(Number(used.bytes) + file.bytes.length <= clubMediaQuota, 'Your Community media limit is 30 MB. Remove an older attachment by deleting its post or reply.', 413);
      } else requireField(input.mediaKind == null, 'Choose an attachment, or remove its format.');
      const [row] = await query(`INSERT INTO community_feed_replies(post_id,parent_id,author_uid,body) VALUES($1,$2,$3,$4)
        RETURNING id::text`, [id, parent, uid, body]);
      if (file) await query('INSERT INTO community_feed_reply_media(reply_id,author_uid,media_type,file_name,content) VALUES($1,$2,$3,$4,$5)', [row.id, uid, file.type, file.name ?? null, file.bytes]);
      return { ok: true, id: row.id };
    }

    requireField(typeof input.enabled === 'boolean', 'Choose whether to keep this action enabled.');
    const target = action === 'like' ? 'community_feed_likes' : 'community_feed_saves';
    if (input.enabled) await query(`INSERT INTO ${target}(post_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [id, uid]);
    else await query(`DELETE FROM ${target} WHERE post_id=$1 AND user_id=$2`, [id, uid]);
    return { ok: true, id };
  }

  return { ready, list, thread, media, replyMedia, change };
}

export function createCommunityFeedHandler(pool, authenticate) {
  const writes = createRateLimiter({ windowMs: 60_000, max: 45 });
  const uploads = createRateLimiter({ windowMs: 60_000, max: 5 });
  const files = createRateLimiter({ windowMs: 60_000, max: 90 });
  const store = db => communityFeedStore(async (sql, values) => (await db.query(sql, values)).rows);
  return async function handle(request, response) {
    const claims = await authenticate(request, response);
    if (!claims) return;
    const { uid } = claims;
    let db;
    try {
      if (request.method === 'GET') {
        const params = new URL(request.url, 'http://localhost').searchParams;
        if (params.has('media')) {
          requireField(files(uid).allowed, 'Too many media requests. Try again in a minute.', 429);
          return send(response, 200, await store(pool).media(uid, params.get('media')));
        }
        if (params.has('replyMedia')) {
          requireField(files(uid).allowed, 'Too many media requests. Try again in a minute.', 429);
          return send(response, 200, await store(pool).replyMedia(uid, params.get('replyMedia')));
        }
        if (params.has('id')) return send(response, 200, await store(pool).thread(uid, params.get('id'), params.get('replyPage')));
        return send(response, 200, await store(pool).list(uid, { filter: params.get('filter') ?? 'latest', page: params.get('page') ?? 1, tag: params.get('tag') }));
      }
      requireField(request.method === 'POST', 'Method not allowed.', 405);
      requireField(writes(uid).allowed, 'Too many Community changes. Try again in a minute.', 429);
      const { error, data } = await readJson(request, clubJsonLimit);
      requireField(!error && data && typeof data === 'object' && !Array.isArray(data), 'Check the Community form details.', error || 400);
      if (data.media != null) requireField(uploads(uid).allowed, 'Too many uploads. Try again in a minute.', 429);
      db = await pool.connect();
      await db.query('BEGIN');
      const result = await store(db).change(uid, data);
      await db.query('COMMIT');
      return send(response, 200, result);
    } catch (error) {
      if (db) await db.query('ROLLBACK').catch(() => {});
      const raced = error.code === '23503';
      return send(response, error.status ?? (raced ? 404 : 503), {
        error: error.status ? error.message : raced ? 'This Community item is no longer available.' : 'The Community feed is temporarily unavailable.',
      });
    } finally { db?.release(); }
  };
}
