import { communityFeedStore } from './community-feed.js';
import { clubMediaQuota } from './club-uploads.js';
import { clubGovernance } from './club-governance.js';
import { mentorEntitlementExistsSql as mentorPlan, sponsoredSeatExistsSql as sponsoredSeat, planGraceCutoffSql as cutoff } from './entitlements.js';

const governanceActions = ['rules','role_save','role_delete','role_assign','member_remove','member_ban','member_unban'];
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function requireField(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
const validText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function communityApi(query) {
  async function people(uid) {
    const profiles = await query(`SELECT w.slug::text, coalesce(nullif(w.display_name,''),p.display_name) AS name,
      (SELECT f.status FROM streak_friends f WHERE f.status<>'ended' AND ((f.user_id=$1 AND f.friend_user_id=p.user_id) OR (f.friend_user_id=$1 AND f.user_id=p.user_id)) LIMIT 1) AS connection,
      w.headline, encode(p.profile_picture,'base64') AS avatar, p.streak_invite_code::text AS code,
      CASE WHEN (w.sections->>'streak')='true' THEN coalesce(s.current,0) END AS streak
      FROM portfolios w JOIN user_profile p USING(user_id) LEFT JOIN streak_state s USING(user_id)
      WHERE w.visibility='public' AND w.user_id<>$1 AND p.onboarded_at IS NOT NULL ORDER BY lower(coalesce(nullif(w.display_name,''),p.display_name)),w.slug`,[uid]);
    // People who were checked in at the same event as you. Only people with a public portfolio can appear here, the same list as above.
    let met = [];
    try {
      met = await query(`SELECT DISTINCT ON (b.user_id) w.slug::text AS slug, e.title FROM event_registrations a
        JOIN event_registrations b ON b.event_id=a.event_id AND b.user_id<>a.user_id AND b.status='checked_in'
        JOIN events e ON e.id=a.event_id JOIN portfolios w ON w.user_id=b.user_id AND w.visibility='public'
        WHERE a.user_id=$1 AND a.status='checked_in' ORDER BY b.user_id, e.starts_at DESC`,[uid]);
    } catch { /* Events tables may not be installed yet; the page works without them. */ }
    const metBy = new Map(met.map(m => [m.slug, m.title]));
    return { profiles: profiles.map(p => (metBy.has(p.slug) ? { ...p, metAt: metBy.get(p.slug) } : p)) };
  }
  return {people};
}

export function groupStore(query,kind){
  if(!['club','space'].includes(kind))throw Error('Invalid group type');
  const table=kind+'s',fk=kind+'_id';
  const governance=kind==='club'?clubGovernance(query):null;
  const entitled = owner => `(${mentorPlan(owner, cutoff)} AND EXISTS(SELECT 1 FROM mentor_verifications v
    WHERE v.user_id=${owner} AND v.status='approved'))`;
  const paid = uid => `(${mentorPlan(uid, cutoff)} OR EXISTS(SELECT 1 FROM report_subscriptions p
    WHERE p.user_id=${uid} AND p.valid_until>${cutoff}) OR ${sponsoredSeat(uid, cutoff)})`;
  async function mentorState(uid){
    const [state]=await query(`SELECT (SELECT status FROM mentor_verifications WHERE user_id=$1) AS verification,
      ${entitled('$1')} AS entitled, EXISTS(SELECT 1 FROM mentor_plan_requests WHERE user_id=$1) AS requested`,[uid]);
    return state;
  }
  function deny(reason){
    throw Object.assign(new Error(reason==='not_verified'?'Verify your mentor account first.':'Unlock the Mentor plan first.'),{status:403,reason});
  }
  async function likesReady() {
    if(kind!=='club')return false;
    const [row]=await query(`SELECT has_table_privilege(rel,'SELECT') AND
      has_table_privilege(rel,'INSERT') AND has_table_privilege(rel,'DELETE') AS enabled
      FROM (SELECT to_regclass('club_post_likes') AS rel) target`,[]);
    return Boolean(row?.enabled);
  }
  const reactionKinds = ['helpful','insightful','well_said','agree'];
  async function socialReady() {
    if(kind!=='club')return false;
    const [row]=await query(`SELECT bool_and(has_table_privilege(rel,'SELECT') AND has_table_privilege(rel,'INSERT') AND has_table_privilege(rel,'DELETE') AND has_table_privilege(rel,'UPDATE')) AS enabled
      FROM (SELECT to_regclass(name) AS rel FROM unnest(ARRAY['club_post_votes','club_reply_votes','club_post_reactions','club_reply_reactions']) AS name) target
      WHERE rel IS NOT NULL HAVING count(*)=4`,[]);
    return Boolean(row?.enabled);
  }
  /** Adds score, the viewer's vote and reaction counts to every post and reply in one pass. */
  async function addSocial(uid,topics){
    const posts=topics.filter(t=>t.kind==='discussion');
    const postIds=posts.map(t=>t.id), replyIds=posts.flatMap(t=>t.replies.map(r=>r.id));
    // Keep bigint IDs as strings in JavaScript, but cast the bound arrays rather than
    // the indexed columns so PostgreSQL can use the existing primary-key indexes.
    const load = (ids, sql) => ids.length ? query(sql,[uid,ids]) : [];
    const [pv,rv,pr,rr]=await Promise.all([
      load(postIds,`SELECT topic_id::text AS id,coalesce(sum(value),0)::int AS score,max(value) FILTER(WHERE user_id=$1) AS mine FROM club_post_votes WHERE topic_id=ANY($2::bigint[]) GROUP BY topic_id`),
      load(replyIds,`SELECT reply_id::text AS id,coalesce(sum(value),0)::int AS score,max(value) FILTER(WHERE user_id=$1) AS mine FROM club_reply_votes WHERE reply_id=ANY($2::bigint[]) GROUP BY reply_id`),
      load(postIds,`SELECT topic_id::text AS id,reaction,count(*)::int AS total,bool_or(user_id=$1) AS mine FROM club_post_reactions WHERE topic_id=ANY($2::bigint[]) GROUP BY topic_id,reaction`),
      load(replyIds,`SELECT reply_id::text AS id,reaction,count(*)::int AS total,bool_or(user_id=$1) AS mine FROM club_reply_reactions WHERE reply_id=ANY($2::bigint[]) GROUP BY reply_id,reaction`),
    ]);
    const votes=new Map([...pv,...rv].map(r=>[r.id,r])), reacts=new Map();
    for(const r of [...pr,...rr]){
      const entry=reacts.get(r.id)??{counts:{},mine:[]};
      entry.counts[r.reaction]=r.total;if(r.mine)entry.mine.push(r.reaction);reacts.set(r.id,entry);
    }
    const fill=item=>{
      const v=votes.get(item.id), r=reacts.get(item.id);
      Object.assign(item,{score:v?.score??0,myVote:v?.mine??0,reactions:r?.counts??{},myReactions:r?.mine??[]});
    };
    for(const t of posts){fill(t);t.replies.forEach(fill);}
  }
  async function mediaReady() {
    if(kind!=='club')return false;
    const [row]=await query(`SELECT
      has_table_privilege(banners,'SELECT') AND has_table_privilege(banners,'INSERT') AND
      has_table_privilege(banners,'UPDATE') AND has_table_privilege(banners,'DELETE') AND
      has_table_privilege(details,'SELECT') AND has_table_privilege(details,'INSERT') AS enabled
      FROM (SELECT to_regclass('club_banners') AS banners, to_regclass('club_post_details') AS details) target`,[]);
    return Boolean(row?.enabled);
  }
  async function clubImagesReady(){
    if(kind!=='club')return false;
    const [row]=await query(`SELECT has_table_privilege(rel,'SELECT') AND
      has_table_privilege(rel,'INSERT') AND has_table_privilege(rel,'UPDATE') AND has_table_privilege(rel,'DELETE') AS enabled
      FROM (SELECT to_regclass('club_images') AS rel) target`,[]);
    return Boolean(row?.enabled);
  }
  async function replyDetailsReady(){
    if(kind!=='club')return false;
    const [row]=await query(`SELECT has_table_privilege(rel,'SELECT') AND
      has_table_privilege(rel,'INSERT') AND has_table_privilege(rel,'UPDATE') AS enabled
      FROM (SELECT to_regclass('club_reply_details') AS rel) target`,[]);
    return Boolean(row?.enabled);
  }
  async function checkMediaQuota(uid,added,replacing=null,replacingImage=null) {
    if(!added)return;
    await query("SELECT pg_advisory_xact_lock(hashtextextended('club-uploads:'||$1,0))",[uid]);
    const replyDetails=await replyDetailsReady(),images=await clubImagesReady();
    const [{ bytes }]=await query(`SELECT
      coalesce((SELECT sum(octet_length(image)) FROM club_banners WHERE uploaded_by=$1 AND club_id IS DISTINCT FROM $2::uuid),0) +
      coalesce((SELECT sum(octet_length(media_data)) FROM club_post_details WHERE uploaded_by=$1),0)
      ${replyDetails?' + coalesce((SELECT sum(octet_length(content)) FROM club_reply_details WHERE uploaded_by=$1),0)':''}
      ${images?' + coalesce((SELECT sum(octet_length(image)) FROM club_images WHERE uploaded_by=$1 AND club_id IS DISTINCT FROM $3::uuid),0)':''} AS bytes`,
      images?[uid,replacing,replacingImage]:[uid,replacing]);
    requireField(Number(bytes)+added<=clubMediaQuota,'Your club media limit is 30 MB.',413);
  }
  async function getUpload(uid,{banner,media,replyMedia=null,clubImage=null,id}) {
    if(clubImage!==null){
      requireField(uuid.test(clubImage)&&await clubImagesReady(),'Club image not found.',404);
      const [file]=await query(`SELECT 'image/jpeg' AS type, encode(i.image,'base64') AS data FROM club_images i
        JOIN clubs c ON c.id=i.club_id WHERE c.id=$1 AND (c.visibility='public' OR
        EXISTS(SELECT 1 FROM club_members m WHERE m.club_id=c.id AND m.user_id=$2))`,[clubImage,uid]);
      requireField(file,'Club image not found.',404);
      return file;
    }
    if(replyMedia!==null){
      requireField(uuid.test(id)&&/^[1-9]\d{0,17}$/.test(replyMedia)&&await replyDetailsReady(),'Club reply attachment not found.',404);
      const [file]=await query(`SELECT d.media_type AS type,d.file_name AS "fileName",encode(d.content,'base64') AS data
        FROM club_reply_details d JOIN club_replies r ON r.id=d.reply_id
        JOIN club_posts p ON p.id=r.topic_id JOIN clubs c ON c.id=p.club_id
        WHERE r.id=$1 AND c.id=$2 AND p.kind='discussion' AND d.content IS NOT NULL AND
          (c.visibility='public' OR EXISTS(SELECT 1 FROM club_members m WHERE m.club_id=c.id AND m.user_id=$3))`,[replyMedia,id,uid]);
      requireField(file,'Club reply attachment not found.',404);
      return file;
    }
    requireField(await mediaReady(),'This club file is unavailable.',404);
    if(banner!==null){
      requireField(uuid.test(banner),'Club banner not found.',404);
      const [file]=await query(`SELECT 'image/jpeg' AS type, encode(b.image,'base64') AS data FROM club_banners b
        JOIN clubs c ON c.id=b.club_id WHERE c.id=$1 AND (c.visibility='public' OR
        EXISTS(SELECT 1 FROM club_members m WHERE m.club_id=c.id AND m.user_id=$2))`,[banner,uid]);
      requireField(file,'Club banner not found.',404);
      return file;
    }
    requireField(uuid.test(id)&&/^[1-9]\d{0,17}$/.test(media),'Club post media not found.',404);
    const [file]=await query(`SELECT d.media_type AS type, encode(d.media_data,'base64') AS data
      FROM club_post_details d JOIN club_posts p ON p.id=d.post_id
      JOIN clubs c ON c.id=p.club_id
      WHERE p.id=$1 AND p.club_id=$2 AND d.media_data IS NOT NULL AND
        ((c.visibility='public' AND p.kind='discussion') OR
          EXISTS(SELECT 1 FROM club_members m WHERE m.club_id=c.id AND m.user_id=$3))`,[media,id,uid]);
    requireField(file,'Club post media not found.',404);
    return file;
  }
  async function memberPreview(id) {
    requireField(kind==='club'&&typeof id==='string'&&uuid.test(id),'Choose a club.');
    // Visitors may see only information each selected member already published.
    const members=await query(`SELECT coalesce(nullif(w.display_name,''),nullif(p.display_name,''),'Member') AS name,
      CASE WHEN w.sections->>'photo'='true'
        AND NOT coalesce((w.sections->'presentation'->'hidden') ? 'hello',false)
        THEN encode(p.profile_picture,'base64') END AS avatar,
      w.slug::text AS "portfolioSlug",c.owner_id=m.user_id AS host
      FROM clubs c JOIN club_members m ON m.club_id=c.id
      JOIN user_profile p ON p.user_id=m.user_id AND p.onboarded_at IS NOT NULL
      JOIN portfolios w ON w.user_id=m.user_id AND w.visibility='public'
      WHERE c.id=$1 AND c.visibility='public'
      ORDER BY (c.owner_id=m.user_id) DESC, m.joined_at, m.user_id
      LIMIT 5`,[id]);
    return {members};
  }
  async function groups(uid,selectedId=null) {
    const likesEnabled=await likesReady(),mediaEnabled=await mediaReady(),replyDetailsEnabled=await replyDetailsReady(),socialEnabled=await socialReady();
    const clubImagesEnabled=mediaEnabled&&await clubImagesReady();
    const selected=uuid.test(selectedId??'')?selectedId:null;
    const followEnabled=kind==='club'&&(await communityFeedStore(query).ready()).available;
    const clubs = await query(`SELECT ${kind==='space'?`c.topic,c.student_level,c.member_cap,c.cohort_start,c.cohort_end,c.space_rules,
      (SELECT json_build_object('display_name',v.display_name,'topics',v.topics,'bio',v.bio,'verified',true,'photo',(SELECT encode(profile_picture,'base64') FROM user_profile WHERE user_id=v.user_id)) FROM mentor_verifications v WHERE v.user_id=c.owner_id AND v.status='approved') AS mentor_profile,`:''} c.id::text,c.name,c.location,c.description,c.owner_id=$1 AS owner,
      ${kind==='club'?"CASE WHEN c.visibility='public' THEN 'open' ELSE 'request' END":'c.join_mode'} AS "joinMode",c.visibility, ${kind==='space'?`(c.status<>'active' OR NOT ${entitled('c.owner_id')} OR (c.owner_id<>$1 AND NOT ${paid('$1')}))`:'false'} AS "readOnly", CASE WHEN c.owner_id=$1 THEN c.invite_code END AS code,
      EXISTS(SELECT 1 FROM ${kind}_requests r WHERE r.${fk}=c.id AND r.user_id=$1) AS pending,
      m.stats_opt_in AS "statsOptIn",m.user_id IS NOT NULL AS joined,(SELECT count(*)::int FROM ${kind}_members WHERE ${fk}=c.id) AS members
      ${kind==='club'?`, m.user_id IS NOT NULL AND (
        EXISTS(SELECT 1 FROM club_posts p WHERE p.club_id=c.id AND p.author_id=$1 AND p.kind='discussion')
        OR EXISTS(SELECT 1 FROM club_replies r JOIN club_posts p ON p.id=r.topic_id WHERE p.club_id=c.id AND r.user_id=$1)
      ) AS participated`:''}
      ${mediaEnabled ? ", (c.visibility='public' OR m.user_id IS NOT NULL) AND EXISTS(SELECT 1 FROM club_banners b WHERE b.club_id=c.id) AS banner" : ''}
      ${clubImagesEnabled ? ", (c.visibility='public' OR m.user_id IS NOT NULL) AND EXISTS(SELECT 1 FROM club_images i WHERE i.club_id=c.id) AS \"hasClubImage\"" : ''}
      FROM ${table} c LEFT JOIN ${kind}_members m ON m.${fk}=c.id AND m.user_id=$1
      WHERE m.user_id IS NOT NULL OR ($2='club' AND (c.visibility='public' OR c.id=$3 OR EXISTS
        (SELECT 1 FROM club_requests pending WHERE pending.club_id=c.id AND pending.user_id=$1)))
      ORDER BY (c.id=$3) DESC NULLS LAST,(m.user_id IS NOT NULL) DESC,c.created_at DESC,c.id`,[uid,kind,selected]);
    const topics = await query(`SELECT t.id::text,t.${fk}::text AS "groupId",t.kind,t.body,t.created_at AS "createdAt",${governance?'CASE WHEN m.user_id IS NOT NULL THEN t.author_id END AS "authorUid",':''}p.display_name AS author,
      ${kind==='club'?"CASE WHEN m.user_id IS NOT NULL OR (published.sections->>'photo'='true' AND NOT coalesce((published.sections->'presentation'->'hidden') ? 'hello',false)) THEN encode(p.profile_picture,'base64') END":"encode(p.profile_picture,'base64')"} AS avatar,
      ${kind==='club'?'published.slug::text AS "portfolioSlug",':''}
      ${followEnabled?'m.user_id IS NOT NULL AND EXISTS(SELECT 1 FROM community_feed_follows f WHERE f.user_id=$1 AND f.author_uid=t.author_id) AS following,':''}
      EXISTS(SELECT 1 FROM ${kind}_checkins WHERE topic_id=t.id AND user_id=$1) AS checked,
      (SELECT count(*)::int FROM ${kind}_checkins k JOIN ${kind}_members cm ON cm.${fk}=c.id AND cm.user_id=k.user_id WHERE k.topic_id=t.id) AS completions,
      coalesce((SELECT json_agg(json_build_object('author',rp.display_name,'avatar',${kind==='club'?"CASE WHEN m.user_id IS NOT NULL OR (reply_portfolio.sections->>'photo'='true' AND NOT coalesce((reply_portfolio.sections->'presentation'->'hidden') ? 'hello',false)) THEN encode(rp.profile_picture,'base64') END":"encode(rp.profile_picture,'base64')"},'body',r.body${followEnabled?",'following',m.user_id IS NOT NULL AND EXISTS(SELECT 1 FROM community_feed_follows f WHERE f.user_id=$1 AND f.author_uid=r.user_id)":''}${kind==='club'?",'portfolioSlug',reply_portfolio.slug::text,'id',r.id::text,'createdAt',r.created_at,'authorUid',CASE WHEN m.user_id IS NOT NULL THEN r.user_id END,'you',m.user_id IS NOT NULL AND r.user_id=$1":''}${replyDetailsEnabled?",'parentId',reply_details.parent_id::text,'mediaType',reply_details.media_type,'fileName',reply_details.file_name":''}) ORDER BY r.id)
        FROM ${kind}_replies r JOIN user_profile rp ON rp.user_id=r.user_id
        ${kind==='club'?"LEFT JOIN portfolios reply_portfolio ON reply_portfolio.user_id=r.user_id AND reply_portfolio.visibility='public'":''}
        ${replyDetailsEnabled?'LEFT JOIN club_reply_details reply_details ON reply_details.reply_id=r.id':''}
        WHERE r.topic_id=t.id),'[]') AS replies
      ${likesEnabled ? `, CASE WHEN t.kind='discussion' THEN
        (SELECT count(*)::int FROM club_post_likes reaction
          JOIN club_members cm ON cm.club_id=t.club_id AND cm.user_id=reaction.user_id WHERE reaction.topic_id=t.id)
        ELSE 0 END AS likes,
        EXISTS(SELECT 1 FROM club_post_likes reaction WHERE reaction.topic_id=t.id AND reaction.user_id=$1) AS liked` : ''}
      ${mediaEnabled ? `, coalesce(details.format,'text') AS format, details.title, details.media_type AS "mediaType"` : ''}
      FROM ${kind}_posts t JOIN ${table} c ON c.id=t.${fk}
      ${kind==='club'?'LEFT JOIN':'JOIN'} ${kind}_members m ON m.${fk}=c.id AND m.user_id=$1
      ${mediaEnabled ? 'LEFT JOIN club_post_details details ON details.post_id=t.id' : ''}
      JOIN user_profile p ON p.user_id=t.author_id
      ${kind==='club'?"LEFT JOIN portfolios published ON published.user_id=t.author_id AND published.visibility='public'":''}
      ${kind==='club'?"WHERE m.user_id IS NOT NULL OR (c.id=$2 AND c.visibility='public' AND t.kind='discussion')":''}
      ORDER BY t.id DESC`,kind==='club'?[uid,selected]:[uid]);
    if(socialEnabled)await addSocial(uid,topics);
    const members=await query(`SELECT cm.${fk}::text AS "groupId",${kind==='club'?'cm.user_id AS uid,published.slug::text AS "portfolioSlug",':''}p.display_name AS name,encode(p.profile_picture,'base64') AS avatar,
      ${followEnabled?'EXISTS(SELECT 1 FROM community_feed_follows f WHERE f.user_id=$1 AND f.author_uid=cm.user_id) AS following,':''}
      cm.joined_at AS "joinedAt",
      CASE WHEN ${kind==='space'?`cm.stats_opt_in AND c.owner_id=$1 AND c.status='active' AND ${entitled('c.owner_id')} AND ${paid('cm.user_id')}`:'false'} THEN
        (SELECT round(100.0*count(*) FILTER(WHERE kept)/nullif(count(*),0)) FROM trade_checks WHERE user_id=cm.user_id) END AS adherence,
      c.owner_id=cm.user_id AS host FROM ${kind}_members cm JOIN ${table} c ON c.id=cm.${fk}
      JOIN user_profile p ON p.user_id=cm.user_id
      ${kind==='club'?"LEFT JOIN portfolios published ON published.user_id=cm.user_id AND published.visibility='public'":''}
      WHERE EXISTS
      (SELECT 1 FROM ${kind}_members self WHERE self.${fk}=c.id AND self.user_id=$1)
      ORDER BY (c.owner_id=cm.user_id) DESC,cm.joined_at`,[uid]);
    const tools=governance?await governance.snapshot(uid):null;
    const delegated=Object.entries(tools?.governance??{}).filter(([,value])=>value.permissions.includes('requests')).map(([id])=>id);
    const requests=await query(`SELECT r.user_id AS member,r.${fk}::text AS "groupId",p.display_name AS name FROM ${kind}_requests r
      JOIN ${table} g ON g.id=r.${fk} JOIN user_profile p ON p.user_id=r.user_id
      WHERE g.owner_id=$1${governance?' OR g.id::text=ANY($2::text[])':''}`,governance?[uid,delegated]:[uid]);
    if(governance){
      const rank=new Map((tools?.rosterRoles??[]).map((role)=>[role.clubId+':'+role.uid,role]));
      for(const person of members){
        const role=rank.get(person.groupId+':'+person.uid);
        Object.assign(person,{roleId:role?.roleId??null,roleName:role?.roleName??(person.host?'Owner':'Member'),priority:role?.priority??(person.host?101:0)});
      }
      members.sort((a,b)=>b.priority-a.priority||a.name?.localeCompare(b.name??'')||0);
    }
    const [viewer]=kind==='club'?await query(`SELECT user_id AS uid,display_name AS name,encode(profile_picture,'base64') AS avatar
      FROM user_profile WHERE user_id=$1`,[uid]):[];
    return {groups:clubs,topics,members,requests,...(kind==='space'?{mentor:await mentorState(uid)}:{
      likesEnabled,socialEnabled,mediaEnabled,clubImagesEnabled,replyManagementEnabled:true,replyDetailsEnabled,replyMediaEnabled:mediaEnabled&&replyDetailsEnabled,followEnabled,viewer,governanceEnabled:tools.governanceEnabled,governance:tools.governance,
    })};
  }
  async function change(uid, input) {
    const {action,body,topicId} = input;
    let id=input.id;
    const label = kind==='space'?'space':'club';
    if(kind==='space' && ['verify','unlock'].includes(action)){
      if(action==='verify')requireField(false,'Complete the mentor verification form.',400);
      else {
        if((await mentorState(uid)).verification!=='approved')deny('not_verified');
        await query('INSERT INTO mentor_plan_requests(user_id) VALUES($1) ON CONFLICT DO NOTHING',[uid]);
      }
      return groups(uid);
    }
    if (action==='create') {
      if(kind==='space')requireField(false,'Create your space from the Mentorship page.',410);
      if(kind==='space'){
        const state=await mentorState(uid);
        if(state.verification!=='approved')deny('not_verified');
        if(!state.entitled)deny('needs_plan');
      }
      requireField(validText(input.name,60) && validText(input.description,400),'Enter a name and description.');
      // Existing Spaces and legacy freeform club values remain valid; a country + region can exceed 60 characters.
      requireField(typeof input.location==='string' && input.location.length<=(kind==='club'?120:60),'Choose a shorter location.');
      const visibility=kind==='space'?'private':input.visibility??'public';
      const joinMode=kind==='space'?(input.joinMode??'invite'):visibility==='public'?'open':'request';
      requireField(['open','invite','request'].includes(joinMode)&&['public','private'].includes(visibility),'Choose valid joining and visibility settings.');
      if(kind==='space'){
        const cap=Number(input.memberCap??50),start=input.cohortStart||null,end=input.cohortEnd||null;
        requireField(['invite','request'].includes(joinMode)&&Number.isInteger(cap)&&cap>=1&&cap<=50,'Choose a valid access mode and member cap up to 50.');
        requireField((!start||/^\d{4}-\d{2}-\d{2}$/.test(start))&&(!end||/^\d{4}-\d{2}-\d{2}$/.test(end))&&(!start||!end||end>=start),'Check your cohort dates.');
        requireField(validText(input.topic??'General',100)&&['Beginner','Intermediate','Advanced','All levels'].includes(input.studentLevel??'All levels')&&validText(input.spaceRules??'Keep discussions educational.',1200),'Check your topic, level and rules.');
        await query(`WITH created AS (INSERT INTO spaces(owner_id,name,description,location,join_mode,topic,student_level,member_cap,cohort_start,cohort_end,space_rules) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id)
          INSERT INTO space_members(user_id,space_id) SELECT $1,id FROM created`,[uid,input.name.trim(),input.description.trim(),input.location.trim(),joinMode,input.topic??'General',input.studentLevel??'All levels',cap,start,end,input.spaceRules??'Keep discussions educational.']);
        return groups(uid);
      }
      if(input.banner||input.clubImage){
        requireField(await mediaReady(),'Club media uploads are not available yet.',409);
        if(input.clubImage)requireField(await clubImagesReady(),'Club image uploads are not available yet.',409);
        await checkMediaQuota(uid,(input.banner?.bytes.length??0)+(input.clubImage?.bytes.length??0));
      }
      const [created]=await query(`WITH created AS (INSERT INTO ${table}(owner_id,name,description,location,join_mode,visibility) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id)
        INSERT INTO ${kind}_members(user_id,${fk}) SELECT $1,id FROM created RETURNING ${fk}::text AS id`,[uid,input.name.trim(),input.description.trim(),input.location.trim(),joinMode,visibility]);
      if(input.banner)await query('INSERT INTO club_banners(club_id,uploaded_by,image) VALUES($1,$2,$3)',[created.id,uid,input.banner.bytes]);
      if(input.clubImage)await query('INSERT INTO club_images(club_id,uploaded_by,image) VALUES($1,$2,$3)',[created.id,uid,input.clubImage.bytes]);
    } else {
      if(action==='join' && input.code){
        requireField(uuid.test(input.code),'Enter a valid invite code.');
        id=(await query(`SELECT id FROM ${table} WHERE invite_code=$1`,[input.code]))[0]?.id;
      }
      requireField(uuid.test(id),'Choose a '+label+'.');
      const [group]=await query(`SELECT owner_id,join_mode,invite_code,visibility, ${kind==='space'?'member_cap,':''} ${kind==='space'?`(status='active' AND ${entitled('owner_id')} AND (owner_id=$2 OR ${paid('$2')}))`:'true'} AS writable FROM ${table} WHERE id=$1 FOR UPDATE`,kind==='space'?[id,uid]:[id]);
      requireField(group,'Group unavailable.',403);
      if(governance&&governanceActions.includes(action)){
        await governance.change(uid,{...input,id},group.owner_id);
        return groups(uid,id);
      }
      if(governance&&action==='join')requireField(!await governance.banned(id,uid),'You cannot join this club.',403);
      if(kind==='space'&&action==='report'){
        requireField(validText(input.reason,600)&&uid!==group.owner_id,'Describe the issue.');
        const member=await query('SELECT 1 FROM space_members WHERE space_id=$1 AND user_id=$2',[id,uid]);requireField(member.length,'Join the space first.',403);
        await query("INSERT INTO mentor_reports(space_id,mentor_id,reporter_id,reason) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING",[id,group.owner_id,uid,input.reason.trim()]);
        await query("UPDATE mentor_verifications SET next_review_at=now() WHERE user_id=$1",[group.owner_id]);return groups(uid);
      }
      if(kind==='space'&&['join','approve','decline','consent'].includes(action))requireField(false,'Spaces are joined with a personal link from your mentor. Open Mentorship.',410);
      if(kind==='space'&&['join','approve'].includes(action)){
        const count=await query('SELECT count(*)::int n FROM space_members WHERE space_id=$1',[id]);requireField(count[0].n<group.member_cap,'This space is full.',409);
      }
      if(!group.writable && !['leave','consent'].includes(action))deny('needs_plan');
      let rows;
      if(action==='consent' && kind==='space'){
        requireField(typeof input.enabled==='boolean','Choose a sharing preference.');
        rows=await query('UPDATE space_members SET stats_opt_in=$3 WHERE user_id=$1 AND space_id=$2 RETURNING space_id',[uid,id,input.enabled]);
      }else if(['approve','decline'].includes(action)){
        const canManage=group.owner_id===uid || (governance&&await governance.can(uid,id,'requests',group.owner_id));
        requireField(canManage,'You don’t have access to manage join requests.',403);
        if(governance&&action==='approve')requireField(!await governance.banned(id,input.member),'This person is banned from the club.',403);
        rows=await query(`DELETE FROM ${kind}_requests WHERE ${fk}=$1 AND user_id=$2 RETURNING user_id`,[id,input.member]);
        if(rows.length && action==='approve')await query(`INSERT INTO ${kind}_members(user_id,${fk}) VALUES($1,$2) ON CONFLICT DO NOTHING`,[input.member,id]);
      }else if(action==='join' && kind==='club'){
        const [member]=await query('SELECT 1 FROM club_members WHERE club_id=$1 AND user_id=$2',[id,uid]);
        if(!member&&group.visibility==='private'){
          // A valid code identifies the club; it does not grant access.
          await query('INSERT INTO club_requests(user_id,club_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[uid,id]);
          return {...await groups(uid,id),requestedClubId:id};
        }
        await query('DELETE FROM club_requests WHERE user_id=$1 AND club_id=$2',[uid,id]);
        if(!member)await query('INSERT INTO club_members(user_id,club_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[uid,id]);
        return {...await groups(uid,id),joinedClubId:id};
      }else if(action==='join' && group.join_mode==='request' && (kind==='space'||input.code!==group.invite_code)){
        await query(`INSERT INTO ${kind}_requests(user_id,${fk}) VALUES($1,$2) ON CONFLICT DO NOTHING`,[uid,id]);
        return groups(uid);
      }else if(action==='join') {
        requireField(group.join_mode!=='invite'||input.code===group.invite_code,'An invite code is required.',403);
        await query(`DELETE FROM ${kind}_requests WHERE user_id=$1 AND ${fk}=$2`,[uid,id]);
        rows=await query(`INSERT INTO ${kind}_members(user_id,${fk}) SELECT $1,id FROM ${table} WHERE id=$2 AND $3='${kind}'
          ON CONFLICT(user_id,${fk}) DO UPDATE SET user_id=excluded.user_id RETURNING ${fk}`,[uid,id,kind]);
      } else if(action==='leave') {
        rows=await query(`DELETE FROM ${kind}_members m USING ${table} c WHERE m.user_id=$1 AND m.${fk}=c.id AND c.id=$2 AND $3='${kind}' AND c.owner_id<>$1 RETURNING c.id`,[uid,id,kind]);
      } else if(kind==='club' && ['edit_reply','delete_reply'].includes(action)){
        const replyId=input.replyId;
        requireField(/^[1-9]\d{0,17}$/.test(topicId)&&/^[1-9]\d{0,17}$/.test(replyId),'Choose a valid reply.');
        const filter=`r.id=$4 AND r.user_id=$1 AND r.topic_id=p.id AND p.club_id=$2 AND p.id=$3
          AND p.kind='discussion' AND EXISTS(SELECT 1 FROM club_members m WHERE m.club_id=p.club_id AND m.user_id=$1)`;
        const params=[uid,id,topicId,replyId];
        if(action==='edit_reply'){
          requireField(validText(body,600),'Enter a reply of up to 600 characters.');
          const [owned]=await query(`SELECT r.id FROM club_replies r JOIN club_posts p ON p.id=r.topic_id
            WHERE ${filter} FOR UPDATE OF r`,params);
          requireField(owned,'This reply is unavailable or does not belong to you.',404);
          rows=await query(`UPDATE club_replies r SET body=$5 FROM club_posts p WHERE ${filter}
            AND r.created_at + interval '15 minutes' > clock_timestamp() RETURNING r.id`,[...params,body.trim()]);
          requireField(rows.length,'The 15-minute editing window has closed.',409);
        }else{
          rows=await query(`DELETE FROM club_replies r USING club_posts p WHERE ${filter} RETURNING r.id`,params);
          requireField(rows.length,'This reply is unavailable or does not belong to you.',404);
        }
      } else if(kind==='club' && action==='post_remove'){
        requireField(/^[1-9]\d{0,17}$/.test(topicId),'Choose a valid discussion post.');
        const [post]=await query(`SELECT p.author_id FROM club_posts p
          JOIN club_members m ON m.club_id=p.club_id AND m.user_id=$1
          WHERE p.club_id=$2 AND p.id=$3 AND p.kind='discussion'`,[uid,id,topicId]);
        requireField(post,'Discussion post not found.',404);
        if(post.author_id!==uid&&group.owner_id!==uid){
          const tools=await governance.snapshot(uid);
          const actor=tools.governance[id];
          const target=tools.rosterRoles.find((role)=>role.clubId===id&&role.uid===post.author_id);
          requireField(post.author_id!==group.owner_id&&actor?.permissions.includes('remove')&&actor.viewerPriority>(target?.priority??0),
            'Your role does not allow you to remove this post.',403);
        }
        rows=await query("DELETE FROM club_posts WHERE id=$1 AND club_id=$2 AND kind='discussion' RETURNING id",[topicId,id]);
      } else if(kind==='club' && action==='club_image') {
        requireField(group.owner_id===uid,'Only the club host can change its image.',403);
        requireField(await mediaReady()&&await clubImagesReady(),'Club image uploads are not available yet.',409);
        if(input.clubImage){
          await checkMediaQuota(uid,input.clubImage.bytes.length,null,id);
          await query(`INSERT INTO club_images(club_id,uploaded_by,image) VALUES($1,$2,$3)
            ON CONFLICT(club_id) DO UPDATE SET uploaded_by=excluded.uploaded_by,image=excluded.image`,[id,uid,input.clubImage.bytes]);
        }else await query('DELETE FROM club_images WHERE club_id=$1',[id]);
        return groups(uid,id);
      } else if(kind==='club' && action==='banner') {
        requireField(group.owner_id===uid,'Only the club host can change its banner.',403);
        requireField(await mediaReady(),'Club banner uploads are not available yet.',409);
        if(input.banner){
          await checkMediaQuota(uid,input.banner.bytes.length,id);
          await query(`INSERT INTO club_banners(club_id,uploaded_by,image) VALUES($1,$2,$3)
            ON CONFLICT(club_id) DO UPDATE SET uploaded_by=excluded.uploaded_by,image=excluded.image`,[id,uid,input.banner.bytes]);
        }else await query('DELETE FROM club_banners WHERE club_id=$1',[id]);
        return groups(uid,id);
      } else if(kind==='club' && (action==='vote'||action==='react')) {
        const reply=input.target==='reply';
        requireField(['post','reply'].includes(input.target)&&/^[1-9]\d{0,17}$/.test(String(input.targetId)),'Choose a valid post or reply.');
        requireField(await socialReady(),'Votes and reactions are not available yet.',409);
        const targetTable=reply?'club_replies':'club_posts', key=reply?'reply_id':'topic_id', into=(reply?'club_reply_':'club_post_');
        // The target must be in this club, the viewer must be a member, and the club must not be read-only.
        const [target]=await query(`SELECT t.id FROM ${targetTable} t ${reply?'JOIN club_posts p ON p.id=t.topic_id':'JOIN club_posts p ON p.id=t.id'}
          JOIN club_members m ON m.club_id=p.club_id AND m.user_id=$1 WHERE p.club_id=$2 AND p.kind='discussion' AND t.id=$3`,[uid,id,input.targetId]);
        requireField(target,'This post or reply is unavailable.',404);
        if(action==='vote'){
          requireField([-1,0,1].includes(input.value),'Choose a valid vote.');
          if(input.value===0)await query(`DELETE FROM ${into}votes WHERE ${key}=$1 AND user_id=$2`,[target.id,uid]);
          else await query(`INSERT INTO ${into}votes(${key},user_id,value) VALUES($1,$2,$3) ON CONFLICT (${key},user_id) DO UPDATE SET value=EXCLUDED.value`,[target.id,uid,input.value]);
        }else{
          requireField(reactionKinds.includes(input.reaction)&&typeof input.enabled==='boolean','Choose a valid reaction.');
          if(input.enabled)await query(`INSERT INTO ${into}reactions(${key},user_id,reaction) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[target.id,uid,input.reaction]);
          else await query(`DELETE FROM ${into}reactions WHERE ${key}=$1 AND user_id=$2 AND reaction=$3`,[target.id,uid,input.reaction]);
        }
        rows=[target];
      } else if(kind==='club' && action==='reaction') {
        requireField(typeof input.liked==='boolean'&&/^[1-9]\d{0,17}$/.test(topicId),'Choose a valid discussion reaction.');
        requireField(await likesReady(),'Post likes are not available yet.',409);
        const mutation=input.liked
          ? 'INSERT INTO club_post_likes(topic_id,user_id) SELECT id,$1 FROM target ON CONFLICT DO NOTHING'
          : 'DELETE FROM club_post_likes WHERE user_id=$1 AND topic_id IN (SELECT id FROM target)';
        rows=await query(`WITH target AS (
          SELECT p.id FROM club_posts p JOIN club_members m ON m.club_id=p.club_id AND m.user_id=$1
          WHERE p.club_id=$2 AND p.id=$3 AND p.kind='discussion'
        ), changed AS (${mutation} RETURNING topic_id) SELECT id FROM target`,[uid,id,topicId]);
      } else {
        requireField(['discussion','goal','reply','check','uncheck',...(kind==='space'?['announcement']:[])].includes(action),'Unknown community action.');
        const member=`FROM ${table} c JOIN ${kind}_members m ON m.${fk}=c.id AND m.user_id=$1 WHERE c.id=$2 AND $3='${kind}'`;
        if(['discussion','goal','announcement'].includes(action)) {
          const format=kind==='club'&&action==='discussion'?(input.format??'text'):'text';
          requireField(['text','photo','video','article'].includes(format),'Choose a valid post format.');
          if(format!=='text')requireField(await mediaReady(),'This post format is not available yet.',409);
          const max=format==='article'?4000:600, media=format==='photo'||format==='video';
          if(media){
            requireField(typeof body==='string'&&body.length<=max,'Enter up to 600 characters for the caption.');
            requireField(input.media?.bytes?.length,'Choose a file to share.');
            await checkMediaQuota(uid,input.media.bytes.length);
          } else requireField(validText(body,max),'Enter up to '+max+' characters.');
          if(format==='article')requireField(validText(input.title,100),'Enter an article title of up to 100 characters.');
          rows=await query(`INSERT INTO ${kind}_posts(author_id,${fk},kind,body) SELECT $1,c.id,$4,$5 ${member}
            AND ($4='discussion' OR c.owner_id=$1) RETURNING id`,[uid,id,kind,action,body.trim()]);
          if(rows.length&&format!=='text')await query(`INSERT INTO club_post_details(post_id,uploaded_by,format,title,media_type,media_data)
            VALUES($1,$2,$3,$4,$5,$6)`,[rows[0].id,uid,format,format==='article'?input.title.trim():null,
            media?input.media.type:null,media?input.media.bytes:null]);
          if(kind==='space' && rows.length && action!=='discussion')
            await query(`INSERT INTO ${action==='goal'?'space_assignments':'space_announcements'}(post_id) VALUES($1)`,[rows[0].id]);
        } else {
          requireField(/^[1-9]\d{0,17}$/.test(topicId),'Choose a discussion or goal.');
          const topic=`FROM ${kind}_posts t WHERE t.id=$4 AND t.${fk} IN (SELECT c.id ${member})`;
          if(action==='reply'){
            requireField(validText(body,600),'Enter a reply of up to 600 characters.');
            const parent=kind==='club'?(input.parentId??null):null;
            const file=kind==='club'?(input.media??null):null;
            if(parent!==null||file!==null){
              requireField(await replyDetailsReady(),'Threaded replies are not available yet.',409);
              if(parent!==null){
                requireField(/^[1-9]\d{0,17}$/.test(parent),'Choose a valid reply.');
                const [validParent]=await query(`SELECT r.id FROM club_replies r JOIN club_posts p ON p.id=r.topic_id
                  JOIN club_members m ON m.club_id=p.club_id AND m.user_id=$1
                  WHERE p.club_id=$2 AND r.topic_id=$3 AND r.id=$4 FOR KEY SHARE OF r`,[uid,id,topicId,parent]);
                requireField(validParent,'This reply does not belong to this discussion.',404);
              }
              if(file!==null){
                requireField(await mediaReady(),'Reply attachments are not available yet.',409);
                requireField(file.bytes?.length&&['image/jpeg','application/pdf'].includes(file.type),'Choose an image or a PDF.');
                await checkMediaQuota(uid,file.bytes.length);
              }
            }
            rows=await query(`INSERT INTO ${kind}_replies(user_id,topic_id,body) SELECT $1,t.id,$5 ${topic} AND t.kind='discussion' RETURNING id`,[uid,id,kind,topicId,body.trim()]);
            if(rows.length&&(parent!==null||file!==null))await query(`INSERT INTO club_reply_details
              (reply_id,parent_id,uploaded_by,media_type,file_name,content) VALUES($1,$2,$3,$4,$5,$6)`,
              [rows[0].id,parent,file?uid:null,file?.type??null,file?input.fileName??null:null,file?.bytes??null]);
          } else if(action==='check'){
            rows=await query(`INSERT INTO ${kind}_checkins(user_id,topic_id) SELECT $1,t.id ${topic} AND t.kind='goal'
              ON CONFLICT(topic_id,user_id) DO UPDATE SET user_id=excluded.user_id RETURNING topic_id`,[uid,id,kind,topicId]);
          } else {
            rows=await query(`DELETE FROM ${kind}_checkins WHERE user_id=$1 AND topic_id IN (SELECT t.id ${topic} AND t.kind='goal') RETURNING topic_id`,[uid,id,kind,topicId]);
          }
        }
      }
      requireField(rows.length,'This action is unavailable for this '+label+'.',403);
    }
    return groups(uid);
  }
  return {groups,change,getUpload,memberPreview};
}
