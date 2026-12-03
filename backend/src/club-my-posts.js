const pageSize = 20;
const sources = new Set(['all','general','club']);

export function myPostsOptions(params) {
  const source=params.get('source')??'all';
  const raw=params.get('page')??'1';
  if(!sources.has(source)||!(/^[1-9]\d{0,5}$/u).test(raw)){
    throw Object.assign(new Error('Choose a valid post source and page.'),{status:400});
  }
  return {source,page:Number(raw)};
}

export async function clubMyPosts(query,uid,{source='all',page=1}={}) {
  const [tables]=await query(`SELECT coalesce(has_table_privilege(to_regclass('community_feed_posts'),'SELECT'),false) AS general,
    coalesce(has_table_privilege(to_regclass('club_post_details'),'SELECT'),false) AS details`,[]);
  const parts=[];
  if(source!=='club'&&tables?.general)parts.push(`SELECT p.id::text AS id, 'general'::text AS source, NULL::text AS "clubId",
    NULL::text AS "clubName", NULL::text AS visibility, p.kind, p.title, left(p.body,280) AS excerpt, char_length(p.body)>280 AS "excerptTruncated", p.created_at AS "createdAt"
    FROM community_feed_posts p WHERE p.author_uid=$1`);
  if(source!=='general')parts.push(`SELECT p.id::text, 'club'::text, c.id::text, c.name, c.visibility,
    CASE WHEN p.kind='goal' THEN 'goal' WHEN ${tables?.details?"d.format='article'":"false"} THEN 'blog' ELSE 'post' END,
    ${tables?.details?'d.title':'NULL::text'}, left(p.body,280), char_length(p.body)>280, p.created_at
    FROM club_posts p JOIN clubs c ON c.id=p.club_id
    ${tables?.details?'LEFT JOIN club_post_details d ON d.post_id=p.id':''}
    WHERE p.author_id=$1 AND p.kind IN ('discussion','goal') AND (EXISTS(SELECT 1 FROM club_members m WHERE m.club_id=c.id AND m.user_id=$1)
      OR (c.visibility='public' AND p.kind='discussion'))`);
  if(!parts.length)return {items:[],page,hasMore:false};
  const rows=await query(`SELECT * FROM (${parts.join(' UNION ALL ')}) AS posts(id,source,"clubId","clubName",visibility,kind,title,excerpt,"excerptTruncated","createdAt")
    ORDER BY "createdAt" DESC,source,id DESC LIMIT $2 OFFSET $3`,[uid,pageSize+1,(page-1)*pageSize]);
  return {items:rows.slice(0,pageSize),page,hasMore:rows.length>pageSize};
}
