import { prepareRasterAttachment } from './raster-attachment.js';
/* Messages: one-to-one chats and small groups between people who are already connected.
   Rules (also written on the page):
   - You can only start a chat with someone you are connected to (People) or who shares a club, space or mentor space with you, or an event host from an eligible RSVP.
   - A new chat is a request: the other person accepts or declines. Until then the sender can send three text messages.
   - Block and Report are always available. Reports preserve the selected message or a short conversation excerpt for admin review.
   - Messages keep to process, not profit: no money amounts; links only after acceptance. Files and voice notes are stored in the database,
     are small, and are deleted after 30 days. A chat disappears when the connection behind it ends.
   Updates arrive by the page asking again every few seconds. Messages are not end-to-end encrypted. */
import { moderateReportedAccount, reportAccessAction } from './report-account-moderation.js';
import { readJson, send } from './http.js';
import { reviewer } from './mentor-verification.js';
import { sniff } from './support-tickets.js';
import { sendChatExport } from './chat-export.js';
import { prepareScreenedChatImage } from './image-moderation.js';
import {getChatLinkPreview} from './chat-link-preview.js';
import {chatLinks} from '../../src/config/chat-links.mjs';
import { contactHostForEvent, eventHostConnection } from './event-contact.js';

export const MAX_BODY = 2000, MAX_FILE = 3 * 1024 * 1024, MAX_VOICE = 1.5 * 1024 * 1024, MAX_VOICE_SECONDS = 120;
export const MAX_GROUP = 20, FILE_DAYS = 30, STORAGE_CAP = 30 * 1024 * 1024, REQUEST_TEXT_LIMIT = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUM = /^\d{1,15}$/;
const EMOJI = new Set(['❤️','😂','😮','😢','🔥','👍']);
const REASONS = ['spam', 'harassment', 'broker-promotion', 'profit-claims', 'other'];
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

/** Returns an error message if the text breaks the chat rules, else null. */
export function rejectText(text, {allowLinks=false,name=false}={}) {
  if (!allowLinks && (/(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|in|me|ly|app|xyz|info|biz|ru|tk|gg)\b|t\.me\/)/i.test(text) || chatLinks(text).length)) return name?'Links are not allowed in chat names.':'Links are allowed after the chat request is accepted.';
  if (/[$€£₹¥]\s?\d|\d\s?(?:usd|inr|eur|gbp|rs\.?|rupees|dollars)\b/i.test(text)) return 'Ledgerline chats are about process, not profit. Leave out money amounts.';
  return null;
}

/** The type of an uploaded chat file, decided from its bytes. Voice notes are audio only. */
export function sniffChat(bytes, name, voice) {
  const starts = (...sig) => sig.every((b, i) => bytes[i] === b);
  if (voice) {
    if (starts(0x1a, 0x45, 0xdf, 0xa3)) return 'audio/webm';
    if (starts(0x4f, 0x67, 0x67, 0x53)) return 'audio/ogg';
    if (bytes.subarray(4, 8).toString() === 'ftyp') return 'audio/mp4';
    if (starts(0x49, 0x44, 0x33) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
    if (starts(0x52, 0x49, 0x46, 0x46) && bytes.subarray(8, 12).toString() === 'WAVE') return 'audio/wav';
    return null;
  }
  const base = sniff(bytes, name);
  if (base) return base;
  if (starts(0x50, 0x4b, 0x03, 0x04)) {
    const ext = /\.(docx|xlsx|pptx)$/i.exec(name)?.[1]?.toLowerCase();
    if (ext) return 'application/vnd.openxmlformats-officedocument.' + { docx: 'wordprocessingml.document', xlsx: 'spreadsheetml.sheet', pptx: 'presentationml.presentation' }[ext];
  }
  if (/\.csv$/i.test(name) && !bytes.includes(0)) return 'text/csv';
  return null;
}

const CONNECTED = (a, b) => `(
  EXISTS (SELECT 1 FROM streak_friends f WHERE f.status='active' AND ((f.user_id=${a} AND f.friend_user_id=${b}) OR (f.user_id=${b} AND f.friend_user_id=${a})))
  OR EXISTS (SELECT 1 FROM club_members x JOIN club_members y ON y.club_id=x.club_id WHERE x.user_id=${a} AND y.user_id=${b})
  OR EXISTS (SELECT 1 FROM space_members x JOIN space_members y ON y.space_id=x.space_id WHERE x.user_id=${a} AND y.user_id=${b})
  OR EXISTS (SELECT 1 FROM spaces s JOIN space_members m ON m.space_id=s.id WHERE (s.owner_id=${a} AND m.user_id=${b}) OR (s.owner_id=${b} AND m.user_id=${a}))
  OR EXISTS (SELECT 1 FROM space_memberships m JOIN spaces s ON s.id=m.space_id WHERE m.status='active' AND ((s.owner_id=${a} AND m.student_id=${b}) OR (s.owner_id=${b} AND m.student_id=${a})))
)`;

const DIRECT_CONNECTED = (a, b) => `(${CONNECTED(a, b)} OR ${eventHostConnection(a, b)})`;

export function createChat(pool, { authenticate, auth, notify = async () => null, now = () => Date.now(), linkPreview = getChatLinkPreview }) {
  const previewLog = new Map();
  let previewsInFlight=0;
  const reactionLog = new Map();
  const sendLog = new Map();           // uid -> recent send times, for the per-minute limit
  const searchLog = new Map();         // per-user history search rate
  const exportLog = new Map();         // bound ZIP generation per member
  const activeExports = new Set();
  const startLog = new Map();          // uid -> recent chat starts, for the per-day limit
  const activeAt = new Map();          // uid -> last authenticated activity ms, for live presence
  const ONLINE_MS = 45_000;
  const touch = (uid) => {
    if (!uid) return;
    if (activeAt.size > 5000) activeAt.clear();
    activeAt.set(uid, now());
  };
  const isOnline = (uid) => {
    const t = activeAt.get(uid);
    return Boolean(t && now() - t < ONLINE_MS);
  };
  const limited = (log, uid, max, windowMs) => {
    const t = now(), list = (log.get(uid) ?? []).filter((x) => t - x < windowMs);
    if (list.length >= max) { log.set(uid, list); return true; }
    list.push(t); log.set(uid, list);
    if (log.size > 5000) log.clear();
    return false;
  };
  let lastSweep = 0;
  async function sweep() {          // expire old files, at most once an hour
    if (now() - lastSweep < 3_600_000) return;
    lastSweep = now();
    await pool.query(`UPDATE chat_files SET data=NULL WHERE data IS NOT NULL AND created_at < now() - make_interval(days => $1)`, [FILE_DAYS]).catch(() => {});
    await pool.query(`DELETE FROM chat_conversations c WHERE c.kind='direct' AND NOT EXISTS (SELECT 1 FROM chat_members m WHERE m.conversation_id=c.id AND m.status='active') AND c.created_at < now() - interval '30 days'`).catch(() => {});
  }

  const connected = async (db, a, b) => (await db.query(`SELECT ${CONNECTED('$1', '$2')} AS ok`, [a, b])).rows[0].ok;
  const directConnected = async (db, a, b) => (await db.query(`SELECT ${DIRECT_CONNECTED('$1', '$2')} AS ok`, [a, b])).rows[0].ok;
  const blockedBetween = async (db, a, b) => (await db.query('SELECT 1 FROM chat_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)', [a, b])).rowCount > 0;
  const nameOf = (alias) => `coalesce(nullif(${alias}.display_name,''),'A Ledgerline member')`;

  async function membership(db, id, uid) {
    if (!UUID.test(String(id ?? ''))) fail(404, 'Chat not found.');
    const { rows: [row] } = await db.query(`SELECT m.status, m.role, c.kind, c.title FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id WHERE m.conversation_id=$1 AND m.user_id=$2`, [id, uid]);
    if (!row) fail(404, 'Chat not found.');
    return row;
  }

  // Keep the badge independent of the inbox and its avatars/previews. A direct chat
  // that would be removed by the inbox cleanup must not add to the badge meanwhile.
  const unlinkedDirect = (chat, viewer) => `${chat}.kind='direct' AND EXISTS (
    SELECT 1 FROM chat_members b WHERE b.conversation_id=${chat}.id AND b.user_id<>${viewer}
      AND NOT ${DIRECT_CONNECTED(viewer, 'b.user_id')})`;
  async function unread(uid) {
    const { rows: [total] } = await pool.query(`
      SELECT count(*)::int AS n
      FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id
      JOIN chat_messages g ON g.conversation_id=c.id
      WHERE m.user_id=$1 AND m.status='active' AND g.id>m.last_read_id
        AND g.sender_id IS DISTINCT FROM $1 AND g.deleted_at IS NULL AND g.kind<>'system'
        AND NOT (${unlinkedDirect('c', '$1')}) AND ${visibleTo('g','$1')}`, [uid]);
    return total.n;
  }

  async function list(uid) {
    // A direct chat ends when the connection behind it does.
    await pool.query(`DELETE FROM chat_conversations c WHERE ${unlinkedDirect('c', '$1')}
      AND EXISTS (SELECT 1 FROM chat_members a WHERE a.conversation_id=c.id AND a.user_id=$1)`, [uid]);
    const { rows } = await pool.query(`
      SELECT c.id::text, c.kind, m.status, m.role, m.muted, m.pinned_at, c.last_message_at,
        CASE WHEN c.kind='group' THEN c.title ELSE (SELECT ${nameOf('p')} FROM chat_members o LEFT JOIN user_profile p ON p.user_id=o.user_id WHERE o.conversation_id=c.id AND o.user_id<>$1 LIMIT 1) END AS title,
        (SELECT count(*)::int FROM chat_members o WHERE o.conversation_id=c.id) AS members,
        (SELECT count(*)::int FROM chat_messages g WHERE g.conversation_id=c.id AND g.id>m.last_read_id AND g.sender_id IS DISTINCT FROM $1 AND g.deleted_at IS NULL AND g.kind<>'system' AND ${visibleTo('g','$1')}) AS unread,
        (SELECT CASE WHEN g.deleted_at IS NOT NULL THEN 'Message deleted' WHEN g.kind='voice' THEN 'Voice message' WHEN g.kind='file' THEN 'File' ELSE left(g.body,80) END FROM chat_messages g WHERE g.conversation_id=c.id AND ${visibleTo('g','$1')} ORDER BY g.id DESC LIMIT 1) AS preview,
        (SELECT o.user_id FROM chat_members o WHERE o.conversation_id=c.id AND o.user_id<>$1 AND c.kind='direct' LIMIT 1) AS other,
        CASE WHEN c.kind='direct' THEN (SELECT encode(p.profile_picture,'base64') FROM chat_members o LEFT JOIN user_profile p ON p.user_id=o.user_id WHERE o.conversation_id=c.id AND o.user_id<>$1 LIMIT 1) END AS avatar
      FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id
      WHERE m.user_id=$1
      ORDER BY (m.pinned_at IS NOT NULL) DESC, m.pinned_at DESC NULLS LAST, c.last_message_at DESC LIMIT 200`, [uid]);
    return { chats: rows.map((r) => ({ ...r, active: r.kind === 'direct' ? isOnline(r.other) : false })), unread: await unread(uid) };
  }

  async function people(uid) {
    const { rows } = await pool.query(`
      SELECT u.user_id AS uid, ${nameOf('p')} AS name, encode(p.profile_picture,'base64') AS avatar FROM (
        SELECT CASE WHEN user_id=$1 THEN friend_user_id ELSE user_id END AS user_id FROM streak_friends WHERE status='active' AND (user_id=$1 OR friend_user_id=$1)
        UNION SELECT y.user_id FROM club_members x JOIN club_members y ON y.club_id=x.club_id WHERE x.user_id=$1 AND y.user_id<>$1
        UNION SELECT y.user_id FROM space_members x JOIN space_members y ON y.space_id=x.space_id WHERE x.user_id=$1 AND y.user_id<>$1
        UNION SELECT m.user_id FROM spaces s JOIN space_members m ON m.space_id=s.id WHERE s.owner_id=$1 AND m.user_id<>$1
        UNION SELECT s.owner_id FROM spaces s JOIN space_members m ON m.space_id=s.id WHERE m.user_id=$1 AND s.owner_id<>$1
        UNION SELECT m.student_id FROM space_memberships m JOIN spaces s ON s.id=m.space_id WHERE m.status='active' AND s.owner_id=$1
        UNION SELECT s.owner_id FROM space_memberships m JOIN spaces s ON s.id=m.space_id WHERE m.status='active' AND m.student_id=$1
      ) u LEFT JOIN user_profile p ON p.user_id=u.user_id
      WHERE NOT EXISTS (SELECT 1 FROM chat_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=u.user_id) OR (b.blocker_id=u.user_id AND b.blocked_id=$1))
      ORDER BY lower(${nameOf('p')}) LIMIT 300`, [uid]);
    return { people: rows };
  }

  const visibleTo = (message, uid) => `NOT EXISTS(
    SELECT 1 FROM chat_members cm WHERE cm.conversation_id=${message}.conversation_id AND cm.user_id=${uid} AND cm.cleared_through_id>=${message}.id
  ) AND NOT EXISTS(SELECT 1 FROM chat_hidden_messages h WHERE h.message_id=${message}.id AND h.user_id=${uid})`;

  let repliesReady = false, nextReplyProbe = -Infinity;
  async function canReply() {
    if (repliesReady || now() < nextReplyProbe) return repliesReady;
    const { rows: [result] } = await pool.query(`SELECT EXISTS (
      SELECT 1 FROM pg_attribute WHERE attrelid='chat_messages'::regclass AND attname='reply_to' AND NOT attisdropped
    ) AS enabled`);
    repliesReady = result.enabled;
    nextReplyProbe = now() + 60_000;
    return repliesReady;
  }

  async function activeChatAccess(db,id,uid) {
    const room = await membership(db,id,uid);
    if (room.status !== 'active') fail(403,'Accept this request to use chat history.');
    if (room.kind === 'direct') {
      const {rows:[other]} = await db.query(`SELECT m.user_id,${nameOf('p')} AS name FROM chat_members m
        LEFT JOIN user_profile p ON p.user_id=m.user_id WHERE m.conversation_id=$1 AND m.user_id<>$2`, [id,uid]);
      if (!other || await blockedBetween(db,uid,other.user_id) || !await directConnected(db,uid,other.user_id)) fail(404,'Chat not found.');
      room.title=other.name;
    }
    return room;
  }

  let reactionsReady = false, nextReactionProbe = -Infinity;
  async function canReact() {
    if (!reactionsReady && now() >= nextReactionProbe) {
      const {rows:[row]} = await pool.query("SELECT to_regclass('chat_message_reactions') IS NOT NULL AS enabled");
      reactionsReady = row.enabled;
      nextReactionProbe = now() + 60_000;
    }
    return reactionsReady;
  }
  async function withReactions(db, id, uid, rows) {
    const ids = rows.filter(m => !m.deleted && m.kind !== 'system').map(m => m.id);
    if (!ids.length) return rows;
    const {rows: counts} = await db.query(`SELECT r.message_id::text, r.emoji, count(*)::int AS count, bool_or(r.user_id=$3) AS mine
      FROM chat_message_reactions r
      JOIN chat_messages g ON g.id=r.message_id
      JOIN chat_members cm ON cm.conversation_id=g.conversation_id AND cm.user_id=r.user_id AND cm.status='active'
      WHERE r.message_id=ANY($2::bigint[]) AND g.conversation_id=$1 AND g.deleted_at IS NULL
        AND ${visibleTo('g','$3')}
        AND NOT EXISTS (SELECT 1 FROM chat_blocks b WHERE (b.blocker_id=$3 AND b.blocked_id=r.user_id)
          OR (b.blocker_id=r.user_id AND b.blocked_id=$3))
      GROUP BY r.message_id,r.emoji ORDER BY r.message_id,r.emoji`, [id, ids, uid]);
    const byId = new Map();
    for (const {message_id, ...reaction} of counts) {
      if (!byId.has(message_id)) byId.set(message_id, []);
      byId.get(message_id).push(reaction);
    }
    return rows.map(m => byId.has(m.id) ? {...m,reactions:byId.get(m.id)} : m);
  }

  async function previewLink(uid,id,message) {
    if(!NUM.test(message))fail(404,'Message not found.');
    async function source() {
      const room=await activeChatAccess(pool,id,uid);
      if(room.kind==='direct'&&!(await pool.query("SELECT 1 FROM chat_members WHERE conversation_id=$1 AND user_id<>$2 AND status='active'",[id,uid])).rowCount)fail(403,'Link previews are available once the chat request is accepted.');
      const {rows:[row]}=await pool.query(`SELECT g.body FROM chat_messages g
        WHERE g.id=$1 AND g.conversation_id=$2 AND g.kind<>'system' AND g.deleted_at IS NULL AND ${visibleTo('g','$3')}
        AND NOT EXISTS(SELECT 1 FROM chat_blocks b WHERE (b.blocker_id=$3 AND b.blocked_id=g.sender_id) OR (b.blocker_id=g.sender_id AND b.blocked_id=$3))`,[message,id,uid]);
      if(!row)fail(404,'Message not found.');
      return chatLinks(row.body)[0]?.href;
    }
    const href=await source();
    if(!href)return {image:null};
    if(previewsInFlight>=4||limited(previewLog,uid,8,60_000))fail(429,'Wait a moment before loading another preview.');
    previewsInFlight++;
    try{
      const image=await linkPreview(href,uid);
      if(image&&await source()!==href)return {image:null};
      return {image};
    } finally {previewsInFlight--;}
  }

  async function history(uid, id, mode, value) {
    await activeChatAccess(pool,id,uid);
    if (mode === 'status') {
      const ids = value?.split(',') ?? [];
      if (!ids.length || ids.length > 120 || ids.some(v=>!NUM.test(v))) fail(400,'Choose valid messages.');
      const { rows } = await pool.query(`SELECT g.id::text,g.deleted_at IS NOT NULL AS deleted
        FROM chat_messages g WHERE g.conversation_id=$1 AND g.id=ANY($2::bigint[]) AND ${visibleTo('g','$3')}`,[id,ids,uid]);
      return { messages:await canReact() ? await withReactions(pool,id,uid,rows) : rows };
    }
    if (mode === 'search') {
      const term = clean(value, 120);
      if (term.length < 2) fail(400, 'Enter at least two characters.');
      if (limited(searchLog, uid, 24, 60_000)) fail(429, 'Wait a moment before searching again.');
      const { rows } = await pool.query(`SELECT g.id::text, ${nameOf('p')} AS sender, g.body, g.created_at
        FROM chat_messages g LEFT JOIN user_profile p ON p.user_id=g.sender_id
        WHERE g.conversation_id=$1 AND g.deleted_at IS NULL AND g.kind<>'system'
          AND strpos(lower(g.body), lower($2)) > 0 AND ${visibleTo('g','$3')} ORDER BY g.id DESC LIMIT 31`, [id, term, uid]);
      return { results: rows.slice(0, 30), more: rows.length > 30 };
    }
    if (!NUM.test(String(value ?? ''))) fail(400, 'Choose a valid message.');
    if (mode === 'around') {
      const { rowCount } = await pool.query(`SELECT 1 FROM chat_messages g WHERE id=$1 AND conversation_id=$2 AND deleted_at IS NULL AND kind<>'system' AND ${visibleTo('g','$3')}`, [value, id, uid]);
      if (!rowCount) fail(404, 'Message no longer available.');
    }
    const page = await messagePage(id, { [mode]: value }, await canReply(), uid);
    if (await canReact()) page.messages = await withReactions(pool,id,uid,page.messages);
    return page;
  }

  async function messagePage(id, { after = '0', before, around }, repliesEnabled, uid) {
    const select = `
      SELECT g.id::text, g.kind, g.sender_id, ${nameOf('p')} AS sender, CASE WHEN g.deleted_at IS NULL THEN g.body END AS body, g.deleted_at IS NOT NULL AS deleted, g.created_at,
        f.id::text AS file_id, f.name AS file_name, f.mime AS file_mime, f.size AS file_size, f.seconds, (f.data IS NOT NULL) AS file_ready
        ${repliesEnabled ? `, CASE WHEN g.deleted_at IS NULL AND q.id IS NOT NULL THEN
          json_build_object('id',q.id::text,'deleted',(q.deleted_at IS NOT NULL OR NOT ${visibleTo('q','$3')}),
            'sender',CASE WHEN q.deleted_at IS NULL AND ${visibleTo('q','$3')} THEN ${nameOf('qp')} END,
            'body',CASE WHEN q.deleted_at IS NULL AND ${visibleTo('q','$3')} THEN left(q.body,160) END,
            'kind',CASE WHEN q.deleted_at IS NULL AND ${visibleTo('q','$3')} THEN q.kind END) END AS reply` : ''}
      FROM chat_messages g LEFT JOIN user_profile p ON p.user_id=g.sender_id LEFT JOIN chat_files f ON f.message_id=g.id AND g.deleted_at IS NULL
      ${repliesEnabled ? 'LEFT JOIN chat_messages q ON q.id=g.reply_to AND q.conversation_id=g.conversation_id LEFT JOIN user_profile qp ON qp.user_id=q.sender_id' : ''}`;
    if (around) {
      const older = await pool.query(select + ` WHERE g.conversation_id=$1 AND g.id<=$2 AND ${visibleTo('g','$3')} ORDER BY g.id DESC LIMIT 31`, [id, around, uid]);
      const newer = await pool.query(select + ` WHERE g.conversation_id=$1 AND g.id>$2 AND ${visibleTo('g','$3')} ORDER BY g.id ASC LIMIT 31`, [id, around, uid]);
      return { messages: [...older.rows.slice(0, 30).reverse(), ...newer.rows.slice(0, 30)], hasOlder: older.rows.length > 30 };
    }
    const { rows } = await pool.query(select + ` WHERE g.conversation_id=$1 AND g.id ${before ? '<' : '>'} $2 AND ${visibleTo('g','$3')} ORDER BY g.id DESC LIMIT 61`,
      [id, before ?? (NUM.test(String(after)) ? after : '0'), uid]);
    return { messages: rows.slice(0, 60).reverse(), hasOlder: rows.length > 60 };
  }

  async function requestTextRemaining(db, id, uid) {
    // Match the send guard: deleted messages still occupy a slot, and personal
    // hiding/clearing never removes them from the conversation's send quota.
    const { rows: [spent] } = await db.query(
      `SELECT count(*)::int AS n FROM chat_messages WHERE conversation_id=$1 AND sender_id=$2 AND kind='text'`, [id, uid]);
    return Math.max(0, REQUEST_TEXT_LIMIT - spent.n);
  }

  async function thread(uid, id, after) {
    const me = await membership(pool, id, uid), repliesEnabled = me.status === 'active' && await canReply();
    const { messages, hasOlder } = me.kind === 'group' && me.status !== 'active' ? { messages:[],hasOlder:false } : await messagePage(id, { after: after ?? '0' }, repliesEnabled, uid);
    const { rows: members } = await pool.query(`SELECT m.user_id AS uid, ${nameOf('p')} AS name, encode(p.profile_picture,'base64') AS avatar, m.role, m.status, m.last_read_id::text FROM chat_members m LEFT JOIN user_profile p ON p.user_id=m.user_id WHERE m.conversation_id=$1 ORDER BY m.joined_at`, [id]);
    if (me.status === 'active' && messages.length) await pool.query('UPDATE chat_members SET last_read_id=GREATEST(last_read_id,$3) WHERE conversation_id=$1 AND user_id=$2', [id, uid, messages[messages.length - 1].id]);
    const other = me.kind === 'direct' ? members.find((m) => m.uid !== uid) : null;
    const reactionsEnabled = me.status === 'active' && await canReact() && (me.kind !== 'direct' || (
      other?.status === 'active' && !await blockedBetween(pool,uid,other.uid) && await directConnected(pool,uid,other.uid)
    ));
    const visibleMessages = reactionsEnabled ? await withReactions(pool,id,uid,messages) : messages;
    const requestRemaining = me.status === 'active' && other?.status === 'request' ? await requestTextRemaining(pool, id, uid) : null;
    return { id, kind: me.kind, status: me.status, role: me.role, title: me.kind === 'group' ? me.title : other?.name ?? 'Chat', avatar: me.kind === 'group' ? null : other?.avatar ?? null, members: members.map(({last_read_id: _read, ...m}) => ({ ...m, you: m.uid === uid, active: m.uid === uid ? true : isOnline(m.uid) })), seenThrough: me.status === 'active' && other?.status === 'active' ? other.last_read_id : null, messages: visibleMessages, hasOlder, repliesEnabled, reactionsEnabled, requestLimit: REQUEST_TEXT_LIMIT, requestRemaining };
  }

  async function post(db, uid, id, { kind, body, file, replyTo }) {
    if (!UUID.test(String(id??''))) fail(404,'Chat not found.');
    // Order message insertion against a participant clearing this chat.
    if (!(await db.query('SELECT id FROM chat_conversations WHERE id=$1 FOR NO KEY UPDATE',[id])).rowCount) fail(404,'Chat not found.');
    const me = await membership(db, id, uid);
    const { rows: [conv] } = await db.query('SELECT kind FROM chat_conversations WHERE id=$1 FOR UPDATE', [id]);
    const { rows: others } = await db.query('SELECT user_id, status, muted FROM chat_members WHERE conversation_id=$1 AND user_id<>$2', [id, uid]);
    if (conv.kind === 'direct') {
      if (!others.length) fail(403, 'This chat has ended.');
      if (await blockedBetween(db, uid, others[0].user_id)) fail(403, 'You cannot message this person.');
      if (!(await directConnected(db, uid, others[0].user_id))) fail(403, 'You are no longer connected to this person.');
    }
    if (me.status === 'request') fail(403, 'Accept this request to reply.');
    if (body) {
      const problem=rejectText(body,{allowLinks:conv.kind==='group'||others[0]?.status==='active'});
      if(problem)fail(400,problem);
    }
    let requestRemaining = null;
    if (conv.kind === 'direct' && others[0]?.status === 'request') {
      if (kind !== 'text') fail(403, 'Files and voice messages can be sent once they accept.');
      requestRemaining = await requestTextRemaining(db, id, uid);
      if (!requestRemaining) fail(403, 'Wait for them to accept before sending more.');
      requestRemaining--;
    }
    if (limited(sendLog, uid, 30, 60_000)) fail(429, 'You are sending messages very quickly. Wait a moment.');
    if (replyTo) {
      const { rowCount } = await db.query(`SELECT 1 FROM chat_messages g WHERE id=$1 AND conversation_id=$2 AND deleted_at IS NULL AND kind<>'system' AND ${visibleTo('g','$3')}`, [replyTo, id, uid]);
      if (!rowCount) fail(404, 'The original message is no longer available.');
    }
    if (file) {
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended('chat-uploads:' || $1::text,0))", [uid]);
      const { rows: [used] } = await db.query(`SELECT coalesce(sum(f.size),0)::bigint AS n FROM chat_files f JOIN chat_messages g ON g.id=f.message_id WHERE g.sender_id=$1 AND f.data IS NOT NULL`, [uid]);
      if (Number(used.n) + file.bytes.length > STORAGE_CAP) fail(413, 'You have used your file space for the last ' + FILE_DAYS + ' days. Files are removed automatically after that.');
    }
    const { rows: [msg] } = replyTo
      ? await db.query('INSERT INTO chat_messages(conversation_id,sender_id,kind,body,reply_to) VALUES($1,$2,$3,$4,$5) RETURNING id::text', [id, uid, kind, body || null, replyTo])
      : await db.query('INSERT INTO chat_messages(conversation_id,sender_id,kind,body) VALUES($1,$2,$3,$4) RETURNING id::text', [id, uid, kind, body || null]);
    if (file) await db.query('INSERT INTO chat_files(message_id,name,mime,size,seconds,data) VALUES($1,$2,$3,$4,$5,$6)', [msg.id, file.name, file.mime, file.bytes.length, file.seconds ?? null, file.bytes]);
    await db.query('UPDATE chat_conversations SET last_message_at=now() WHERE id=$1', [id]);
    await db.query('UPDATE chat_members SET last_read_id=$3 WHERE conversation_id=$1 AND user_id=$2', [id, uid, msg.id]);
    return { id: msg.id, requestRemaining, recipients: others.filter((o) => !o.muted).map((o) => o.user_id) };
  }

  const tell = async (recipients, id, from) => {
    if (!recipients.length) return;
    const { rows: [p] } = await pool.query("SELECT coalesce(nullif(display_name,''),'Someone') AS n FROM user_profile WHERE user_id=$1", [from]).catch(() => ({ rows: [] }));
    const alert = { title: (p?.n ?? 'Someone') + ' sent you a message', body: 'Open Messages to read it.', target: '/messages', actor: from, dedupe: 'chat:' + id + ':' + new Date(now()).toISOString().slice(0, 13) };
    await Promise.allSettled(recipients.map(async uid => notify(uid, 'community', alert)));
  };

  const transaction = async (work) => {
      const db = await pool.connect();
      try { await db.query('BEGIN'); const out = await work(db); await db.query('COMMIT'); return out; }
      catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
      finally { db.release(); }
  };
  const audit = (db, uid, action, reportId, detail) => db.query(
    'INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)',
    [uid, 'chat_' + action, reportId, JSON.stringify(detail)]);
  async function actions(request, response, claims, data) {
    const uid = claims.uid, action = String(data.action ?? '');
    if (action === 'ping') return send(response, 200, { ok: true });

    if (action === 'start' || action === 'start_event_host') {
      const eventContact = action === 'start_event_host';
      const other = eventContact ? await contactHostForEvent(pool, uid, data.slug) : clean(data.uid, 128);
      if (eventContact && !other) fail(403, 'Request to join or RSVP before messaging the host.');
      if (!other || other === uid) fail(400, 'Choose who to message.');
      if (!eventContact && !(await connected(pool, uid, other))) fail(403, 'You can message people you are connected to or share a club or space with.');
      if (await blockedBetween(pool, uid, other)) fail(403, 'You cannot message this person.');
      const key = [uid, other].sort().join(':');
      const found = (await pool.query('SELECT id::text FROM chat_conversations WHERE direct_key=$1', [key])).rows[0];
      if (found) return send(response, 200, { id: found.id });
      if (limited(startLog, uid, 10, 86_400_000)) fail(429, 'You have started a lot of chats today. Try again tomorrow.');
      const id = await transaction(async (db) => {
        const { rows: [c] } = await db.query(`INSERT INTO chat_conversations(kind,direct_key,created_by) VALUES('direct',$1,$2)
          ON CONFLICT (direct_key) DO NOTHING RETURNING id::text`, [key, uid]);
        if (!c) return (await db.query('SELECT id::text FROM chat_conversations WHERE direct_key=$1', [key])).rows[0]?.id;
        await db.query(`INSERT INTO chat_members(conversation_id,user_id,role,status) VALUES($1,$2,'member','active'),($1,$3,'member','request')`, [c.id, uid, other]);
        return c.id;
      });
      if (!id) fail(409, 'The conversation changed. Try again.');
      return send(response, 201, { id });
    }
    if (action === 'group_create') {
      const title = clean(data.title, 60);
      const ids = [...new Set((Array.isArray(data.members) ? data.members : []).map((x) => clean(x, 128)).filter((x) => x && x !== uid))];
      if (!title) fail(400, 'Give the group a name.');
      if (title && rejectText(title,{name:true})) fail(400, rejectText(title,{name:true}));
      if (!ids.length || ids.length > MAX_GROUP - 1) fail(400, 'Choose between 1 and ' + (MAX_GROUP - 1) + ' people.');
      if (limited(startLog, uid, 10, 86_400_000)) fail(429, 'You have started a lot of chats today. Try again tomorrow.');
      const id = await transaction(async (db) => {
        const { rows: [permission] } = await db.query(`
          SELECT NOT EXISTS(
            SELECT 1 FROM unnest($2::text[]) AS invitee(uid)
            WHERE NOT ${CONNECTED('$1', 'invitee.uid')}
              OR EXISTS (SELECT 1 FROM chat_blocks b WHERE
                (b.blocker_id=$1 AND b.blocked_id=invitee.uid) OR (b.blocker_id=invitee.uid AND b.blocked_id=$1))
          ) AS ok`, [uid, ids]);
        if (!permission.ok) fail(403, 'You can only add people you are connected to.');
        const { rows: [c] } = await db.query(`INSERT INTO chat_conversations(kind,title,created_by) VALUES('group',$1,$2) RETURNING id::text`, [title, uid]);
        await db.query(`INSERT INTO chat_members(conversation_id,user_id,role,status)
          SELECT $1::uuid,$2::text,'owner','active'
          UNION ALL SELECT $1::uuid,invitee.uid,'member','request' FROM unnest($3::text[]) AS invitee(uid)`, [c.id, uid, ids]);
        await db.query(`INSERT INTO chat_messages(conversation_id,kind,body) VALUES($1,'system','Group created')`, [c.id]);
        return c.id;
      });
      return send(response, 201, { id });
    }

    const id = data.id;
    if (action === 'react') {
      const message = String(data.message ?? '');
      const emoji = data.emoji;
      if (!NUM.test(message) || (emoji !== null && !EMOJI.has(emoji))) fail(400,'Choose a valid message and emoji.');
      if (limited(reactionLog,uid,60,60_000)) fail(429,'You’re reacting very quickly. Try again in a moment.');
      if (!await canReact()) fail(503,'Message reactions are temporarily unavailable.');
      const reactions = await transaction(async db => {
        // Match the clear-chat lock order. The message lock orders reactions against unsend/moderation.
        if (!UUID.test(String(id??'')) || !(await db.query('SELECT id FROM chat_conversations WHERE id=$1 FOR NO KEY UPDATE',[id])).rowCount) fail(404,'Chat not found.');
        const room = await activeChatAccess(db,id,uid);
        const {rows: members} = await db.query('SELECT user_id,status FROM chat_members WHERE conversation_id=$1 AND (user_id=$2 OR $3) FOR SHARE',[id,uid,room.kind==='direct']);
        if (!members.some(m=>m.user_id===uid&&m.status==='active') || (room.kind==='direct'&&(members.length!==2||members.some(m=>m.status!=='active')))) fail(403,'You can react once the chat request is accepted.');
        const {rowCount} = await db.query(`SELECT g.id FROM chat_messages g WHERE g.id=$1 AND g.conversation_id=$2
          AND g.kind<>'system' AND g.deleted_at IS NULL AND ${visibleTo('g','$3')}
          AND NOT EXISTS (SELECT 1 FROM chat_blocks b WHERE (b.blocker_id=$3 AND b.blocked_id=g.sender_id)
            OR (b.blocker_id=g.sender_id AND b.blocked_id=$3)) FOR UPDATE`,[message,id,uid]);
        if (!rowCount) fail(404,'Message not found.');
        if (emoji===null) await db.query('DELETE FROM chat_message_reactions WHERE message_id=$1 AND user_id=$2',[message,uid]);
        else await db.query(`INSERT INTO chat_message_reactions(message_id,user_id,emoji) VALUES($1,$2,$3)
          ON CONFLICT(message_id,user_id) DO UPDATE SET emoji=excluded.emoji`,[message,uid,emoji]);
        const [row] = await withReactions(db,id,uid,[{id:message}]);
        return row.reactions ?? [];
      });
      return send(response,200,{reactions});
    }
    if (action === 'send') {
      const kind = data.kind === 'voice' ? 'voice' : data.kind === 'file' ? 'file' : 'text';
      const body = clean(data.body, MAX_BODY);
      let file = null;
      if (kind === 'text') {
        if (!body) fail(400, 'Write a message first.');
      } else {
        if (typeof data.data !== 'string') fail(400, 'Choose a file.');
        let bytes = Buffer.from(data.data, 'base64');
        let name = clean(String(data.name ?? '').split(/[\\/]/).pop(), 120).replace(/[<>:"|?*]/g, '_') || (kind === 'voice' ? 'voice-message' : 'file');
        if (!bytes.length) fail(400, 'That file is empty.');
        if (bytes.length > (kind === 'voice' ? MAX_VOICE : MAX_FILE)) fail(413, kind === 'voice' ? 'Voice messages can be up to 1.5 MB.' : 'Files can be up to 3 MB each.');
        let mime = sniffChat(bytes, name, kind === 'voice');
        if (!mime) fail(415, kind === 'voice' ? 'That is not a supported voice recording.' : 'Send an image, a PDF, a Word, Excel or PowerPoint file, or a .txt or .csv file.');
        if(mime.startsWith('image/')){
          // Do not send any image to a screening provider for an unauthorised conversation.
          const room=await membership(pool,id,uid);
          if(room.status!=='active')fail(403,'Accept the chat request before sharing an image.');
          if(room.kind==='direct')await activeChatAccess(pool,id,uid);
          const cleanImage = await prepareRasterAttachment(bytes, mime, MAX_FILE);
          if (!cleanImage) fail(415, 'Choose a valid JPG, PNG, GIF or WebP image within the size limits.');
          const screened=await prepareScreenedChatImage(cleanImage,uid);
          bytes=cleanImage;
          if(screened){bytes=screened;mime='image/jpeg';name=(name.replace(/\.[^.]+$/,'').slice(0,115)||'photo')+'.jpg';}
        }
        const seconds = kind === 'voice' ? Math.min(MAX_VOICE_SECONDS, Math.max(1, Math.round(Number(data.seconds) || 1))) : null;
        file = { name, mime, bytes, seconds };
      }
      if (body && rejectText(body,{allowLinks:true})) fail(400, rejectText(body,{allowLinks:true}));
      const replyTo = data.replyTo == null ? null : String(data.replyTo);
      if (replyTo !== null) {
        if (!NUM.test(replyTo)) fail(400, 'Choose a valid message to reply to.');
        if (!await canReply()) fail(409, 'Replies are not available yet. You can still send a regular message.');
      }
      const out = await transaction((db) => post(db, uid, id, { kind, body, file, replyTo }));
      void tell(out.recipients, id, uid).catch(() => {});
      return send(response, 201, { id: out.id, requestRemaining: out.requestRemaining });
    }
    if (action === 'accept') {
      await transaction(async (db) => {
        const me = await membership(db, id, uid);
        if (me.status !== 'request') return;
        await db.query(`UPDATE chat_members SET status='active', last_read_id=0 WHERE conversation_id=$1 AND user_id=$2`, [id, uid]);
        if (me.kind === 'group') await db.query(`INSERT INTO chat_messages(conversation_id,kind,body) SELECT $1,'system',coalesce(nullif(p.display_name,''),'A member')||' joined' FROM user_profile p WHERE p.user_id=$2`, [id, uid]);
      });
      return send(response, 200, { ok: true });
    }
    if (action === 'decline' || action === 'leave') {
      await transaction(async (db) => {
        const me = await membership(db, id, uid);
        if (me.kind === 'direct') { await db.query('DELETE FROM chat_conversations WHERE id=$1', [id]); return; }
        if (action === 'leave' && me.status === 'active') await db.query(`INSERT INTO chat_messages(conversation_id,kind,body) SELECT $1,'system',coalesce(nullif(p.display_name,''),'A member')||' left' FROM user_profile p WHERE p.user_id=$2`, [id, uid]);
        await db.query('DELETE FROM chat_members WHERE conversation_id=$1 AND user_id=$2', [id, uid]);
        const { rows: [rest] } = await db.query(`SELECT count(*) FILTER (WHERE status='active')::int AS active, count(*) FILTER (WHERE role='owner')::int AS owners FROM chat_members WHERE conversation_id=$1`, [id]);
        if (!rest.active) await db.query('DELETE FROM chat_conversations WHERE id=$1', [id]);
        else if (!rest.owners) await db.query(`UPDATE chat_members SET role='owner' WHERE conversation_id=$1 AND user_id=(SELECT user_id FROM chat_members WHERE conversation_id=$1 AND status='active' ORDER BY joined_at LIMIT 1)`, [id]);
      });
      return send(response, 200, { ok: true });
    }
    if (action === 'pin' || action === 'unpin') {
      const me = await membership(pool, id, uid);
      if (action === 'pin') {
        const { rows: [n] } = await pool.query('SELECT count(*)::int AS n FROM chat_members WHERE user_id=$1 AND pinned_at IS NOT NULL', [uid]);
        if (n.n >= 5 && me) fail(400, 'You can pin up to 5 chats.');
      }
      await pool.query('UPDATE chat_members SET pinned_at=CASE WHEN $3 THEN now() ELSE NULL END WHERE conversation_id=$1 AND user_id=$2', [id, uid, action === 'pin']);
      return send(response, 200, { ok: true });
    }
    if (action === 'mute' || action === 'unmute') {
      await membership(pool, id, uid);
      await pool.query('UPDATE chat_members SET muted=$3 WHERE conversation_id=$1 AND user_id=$2', [id, uid, action === 'mute']);
      return send(response, 200, { ok: true });
    }
    if (action === 'rename') {
      const me = await membership(pool, id, uid);
      const title = clean(data.title, 60);
      if (me.kind !== 'group' || me.role !== 'owner') fail(403, 'Only the group owner can rename it.');
      if (!title) fail(400, 'Give the group a name.');
      if (rejectText(title,{name:true})) fail(400, rejectText(title,{name:true}));
      await pool.query('UPDATE chat_conversations SET title=$2 WHERE id=$1', [id, title]);
      return send(response, 200, { ok: true });
    }
    if (action === 'add' || action === 'remove') {
      const me = await membership(pool, id, uid);
      const other = clean(data.uid, 128);
      if (me.kind !== 'group' || me.role !== 'owner') fail(403, 'Only the group owner can change who is in it.');
      if (!other || other === uid) fail(400, 'Choose a person.');
      if (action === 'remove') { await pool.query('DELETE FROM chat_members WHERE conversation_id=$1 AND user_id=$2', [id, other]); return send(response, 200, { ok: true }); }
      const { rows: [n] } = await pool.query('SELECT count(*)::int AS n FROM chat_members WHERE conversation_id=$1', [id]);
      if (n.n >= MAX_GROUP) fail(400, 'A group can hold ' + MAX_GROUP + ' people.');
      if (!(await connected(pool, uid, other)) || await blockedBetween(pool, uid, other)) fail(403, 'You can only add people you are connected to.');
      await pool.query(`INSERT INTO chat_members(conversation_id,user_id,role,status) VALUES($1,$2,'member','request') ON CONFLICT DO NOTHING`, [id, other]);
      return send(response, 200, { ok: true });
    }
    if (action === 'clear_chat') {
      if (!UUID.test(String(id??''))) fail(404,'Chat not found.');
      await transaction(async db=>{
        if (!(await db.query('SELECT id FROM chat_conversations WHERE id=$1 FOR NO KEY UPDATE',[id])).rowCount) fail(404,'Chat not found.');
        if ((await membership(db,id,uid)).status!=='active') fail(403,'Accept this request to clear history.');
        await db.query(`UPDATE chat_members m SET cleared_through_id=GREATEST(m.cleared_through_id,last.id)
          FROM (SELECT coalesce(max(id),0) AS id FROM chat_messages WHERE conversation_id=$1) last
          WHERE m.conversation_id=$1 AND m.user_id=$2`,[id,uid]);
      });
      return send(response,200,{ok:true});
    }
    if (action === 'hide_message') {
      const me = await membership(pool,id,uid);
      if ((me.kind === 'group' && me.status !== 'active') || !NUM.test(String(data.message??''))) fail(404,'Message not found.');
      const { rowCount } = await pool.query(`INSERT INTO chat_hidden_messages(user_id,message_id)
        SELECT $3,id FROM chat_messages WHERE id=$1 AND conversation_id=$2 AND kind<>'system'
        ON CONFLICT DO NOTHING`,[data.message,id,uid]);
      // Repeating a personal hide is harmless.
      if (!rowCount && !(await pool.query(`SELECT 1 FROM chat_hidden_messages h JOIN chat_messages g ON g.id=h.message_id
        WHERE h.message_id=$1 AND g.conversation_id=$2 AND h.user_id=$3`,[data.message,id,uid])).rowCount) fail(404,'Message not found.');
      return send(response,200,{ok:true});
    }
    if (action === 'delete_message') {
      await membership(pool, id, uid);
      if (!NUM.test(String(data.message ?? ''))) fail(404, 'Message not found.');
      await transaction(async (db) => {
        // Lock before checking provenance so an unsend waiting on a concurrent moderator hide
        // sees its committed audit entry in the next statement's snapshot.
        const { rows: [message] } = await db.query(`SELECT
          extract(epoch FROM deleted_at)::text AS stamp
          FROM chat_messages WHERE id=$1 AND conversation_id=$2 AND sender_id=$3 AND kind<>'system'
          FOR UPDATE`, [data.message,id,uid]);
        if (!message) fail(404, 'Message not found.');
        if (message.stamp !== null) {
          const hidden = await db.query(`SELECT 1 FROM admin_audit_log
            WHERE action='chat_report_message_hidden' AND detail->>'messageId'=$1
              AND detail->>'stamp'=$2 LIMIT 1`, [String(data.message), message.stamp]);
          if (!hidden.rowCount) return; // Already unsent or purged.
        }
        const { rowCount } = await db.query(`UPDATE chat_messages SET deleted_at=clock_timestamp(),body=NULL
          WHERE id=$1 AND created_at > clock_timestamp() - interval '15 minutes'`, [data.message]);
        if (!rowCount) fail(409, 'You can only delete a message for everyone within 15 minutes of sending it.');
        await db.query('UPDATE chat_files SET data=NULL WHERE message_id=$1', [data.message]);
      });
      return send(response, 200, { ok: true });
    }
    if (action === 'block' || action === 'unblock') {
      const other = clean(data.uid, 128);
      if (!other || other === uid) fail(400, 'Choose a person.');
      if (action === 'block') await pool.query('INSERT INTO chat_blocks(blocker_id,blocked_id) SELECT $1,firebase_uid FROM ledgerline_accounts WHERE firebase_uid=$2 ON CONFLICT DO NOTHING', [uid, other]);
      else await pool.query('DELETE FROM chat_blocks WHERE blocker_id=$1 AND blocked_id=$2', [uid, other]);
      return send(response, 200, { ok: true });
    }
    if (action === 'report') {
      await membership(pool, id, uid);
      const reason = REASONS.includes(data.reason) ? data.reason : 'other';
      const note = clean(data.note, 500) || null;
      const messageId = data.message == null ? null : String(data.message);
      if (messageId !== null && !NUM.test(messageId)) fail(404, 'Message not found.');
      const created = await transaction(async (db) => {
        // Serialize duplicate submissions, even on different server instances.
        const locked = await db.query('SELECT id FROM chat_conversations WHERE id=$1 FOR UPDATE', [id]);
        if (!locked.rowCount) fail(404, 'Chat not found.');
        const me = await membership(db, id, uid);
        const { rowCount } = await db.query(`SELECT 1 FROM chat_reports WHERE reporter_id=$1 AND conversation_id=$2
          AND message_id IS NOT DISTINCT FROM $3::bigint AND status='open'`, [uid,id,messageId]);
        if (rowCount) return false;
        let reported, evidence;
        const fields = "id::text,sender_id,kind,body,created_at";
        if (messageId) {
          if (me.kind==='group'&&me.status!=='active') fail(404,'That message is not available to report.');
          const { rows } = await db.query(`SELECT ${fields} FROM chat_messages
            WHERE id=$1 AND conversation_id=$2 AND sender_id<>$3 AND deleted_at IS NULL AND kind<>'system' AND ${visibleTo('chat_messages','$3')} FOR SHARE`, [messageId,id,uid]);
          if (!rows.length) fail(404, 'That message is no longer available to report.');
          reported = rows[0].sender_id;
          evidence = rows;
        } else {
          const other = me.kind === 'direct' ? (await db.query('SELECT user_id FROM chat_members WHERE conversation_id=$1 AND user_id<>$2 LIMIT 1', [id,uid])).rows[0] : null;
          reported = other?.user_id ?? null;
          const { rows } = await db.query(`SELECT ${fields} FROM chat_messages WHERE conversation_id=$1
            AND deleted_at IS NULL AND kind<>'system' AND ${visibleTo('chat_messages','$2')} ORDER BY id DESC LIMIT 15`, [id,uid]);
          evidence = me.kind==='group'&&me.status!=='active' ? [] : rows.reverse();
        }
        const { rows: [report] } = await db.query(`INSERT INTO chat_reports(conversation_id,reporter_id,reported_id,reason,note,excerpt,message_id)
          VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id::text`, [id,uid,reported,reason,note,JSON.stringify(evidence),messageId]);
        await audit(db,uid,'report_submitted',report.id,{ scope: messageId ? 'message' : 'chat', reason });
        return true;
      });
      return send(response, created ? 201 : 200, { ok: true });
    }
    fail(400, 'Unknown request.');
  }

  async function handler(request, response) {
    const claims = await authenticate(request, response);
    if (!claims) return;
    touch(claims.uid);
    try {
      sweep();
      const url = new URL(request.url, 'http://localhost');
      if (request.method === 'GET') {
        if (url.searchParams.has('people')) return send(response, 200, await people(claims.uid));
        if (url.searchParams.has('blocked')) return send(response, 200, { blocked: (await pool.query(`SELECT b.blocked_id AS uid, ${nameOf('p')} AS name FROM chat_blocks b LEFT JOIN user_profile p ON p.user_id=b.blocked_id WHERE b.blocker_id=$1`, [claims.uid])).rows });
        if (url.searchParams.has('unread')) return send(response, 200, { unread: await unread(claims.uid) });
        const file = url.searchParams.get('file');
        if (file !== null) {
          if (!NUM.test(file)) fail(404, 'File not found.');
          const { rows: [f] } = await pool.query(`SELECT f.name,f.mime,f.data FROM chat_files f
            JOIN chat_messages g ON g.id=f.message_id JOIN chat_conversations c ON c.id=g.conversation_id
            JOIN chat_members m ON m.conversation_id=c.id AND m.user_id=$2 AND m.status='active'
            WHERE f.id=$1 AND g.deleted_at IS NULL AND ${visibleTo('g','$2')}
            AND (c.kind='group' OR (c.kind='direct' AND EXISTS (
              SELECT 1 FROM chat_members peer WHERE peer.conversation_id=c.id AND peer.user_id<>$2
              AND ${DIRECT_CONNECTED('$2','peer.user_id')}
              AND NOT EXISTS (SELECT 1 FROM chat_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=peer.user_id)
                 OR (b.blocker_id=peer.user_id AND b.blocked_id=$2))
            )))`, [file, claims.uid]);
          if (!f) fail(404, 'File not found.');
          if (!f.data) fail(410, 'This file was removed after ' + FILE_DAYS + ' days.');
          return send(response, 200, { name: f.name, type: f.mime, data: Buffer.from(f.data).toString('base64') });
        }
        const id = url.searchParams.get('id');
        if (id && url.searchParams.has('preview')) return send(response,200,await previewLink(claims.uid,id,url.searchParams.get('preview')));
        if (id && url.searchParams.get('export')==='zip') {
          if (!UUID.test(id)) fail(404,'Chat not found.');
          if (activeExports.has(claims.uid)||limited(exportLog,claims.uid,6,60_000)) fail(429,'Wait a moment and try exporting again.');
          if (activeExports.size>=4) fail(503,'Chat export is busy. Try again in a moment.');
          activeExports.add(claims.uid);
          try { return await sendChatExport(pool,response,claims.uid,id,{access:activeChatAccess,visibleTo}); }
          finally { activeExports.delete(claims.uid); }
        }
        if (id) for (const mode of ['search', 'before', 'around', 'status']) {
          if (url.searchParams.has(mode)) return send(response, 200, await history(claims.uid, id, mode, url.searchParams.get(mode)));
        }
        if (id) return send(response, 200, await thread(claims.uid, id, url.searchParams.get('after')));
        return send(response, 200, await list(claims.uid));
      }
      const { data, error } = await readJson(request, 4.6 * 1024 * 1024);
      if (error || !data || typeof data !== 'object') return send(response, error ?? 400, { error: 'Enter a valid request.' });
      await actions(request, response, claims, data);
    } catch (error) {
      if (error?.status) return send(response, error.status, { error: error.message });
      throw error;
    }
  }

  // The audit log holds IDs and actions only. Report evidence stays inside the restricted queue.
  async function admin(request, response) {
    const claims = await authenticate(request, response);
    if (!claims) return;
    if (!(await reviewer(claims, auth))) return send(response, 403, { error: 'Not allowed.' });
    try {
      if (request.method === 'GET') {
        const id = new URL(request.url,'http://localhost').searchParams.get('report');
        if (id !== null && !NUM.test(id)) fail(400,'Choose a valid report.');
        const { rows } = await pool.query(`SELECT r.id::text, r.conversation_id::text AS conversation, r.message_id::text,
          r.reason,r.note,r.status,r.excerpt,r.created_at,r.handled_at,r.reported_id,
          ${nameOf('a')} AS reporter, ${nameOf('b')} AS reported,
          EXISTS(SELECT 1 FROM chat_messages g WHERE g.id=r.message_id AND g.conversation_id=r.conversation_id AND g.deleted_at IS NULL) AS can_remove,
          EXISTS(SELECT 1 FROM chat_messages g JOIN admin_audit_log a ON a.target=r.id::text
            WHERE g.id=r.message_id AND g.conversation_id=r.conversation_id AND a.action='chat_report_message_hidden'
            AND a.detail->>'messageId'=g.id::text AND a.detail->>'stamp'=extract(epoch FROM g.deleted_at)::text) AS can_restore,
          coalesce((SELECT jsonb_object_agg(c.recipient_role,c.ticket_id::text) FROM chat_report_contacts c WHERE c.report_id=r.id),'{}') AS contacts,
          (SELECT count(*)::int FROM chat_reports x WHERE x.reported_id=r.reported_id AND x.id<>r.id) AS prior_against,
          (SELECT count(*)::int FROM chat_reports x WHERE x.reported_id=r.reported_id AND x.id<>r.id AND x.status='actioned') AS prior_actioned,
          (SELECT count(*)::int FROM chat_reports x WHERE x.reporter_id=r.reporter_id AND x.id<>r.id) AS reporter_total,
          (SELECT count(*)::int FROM chat_reports x WHERE x.reporter_id=r.reporter_id AND x.id<>r.id AND x.status='dismissed') AS reporter_dismissed
          FROM chat_reports r LEFT JOIN user_profile a ON a.user_id=r.reporter_id LEFT JOIN user_profile b ON b.user_id=r.reported_id
          WHERE ($1::bigint IS NULL OR r.id=$1) ORDER BY (r.status='open') DESC,r.id DESC LIMIT 100`, [id]);
        return send(response, 200, { reports: rows });
      }
      const { data, error } = await readJson(request, 12_000);
      const action = data?.action;
      if (error || !NUM.test(String(data?.id ?? '')) || (!['dismiss','resolve','remove','restore_message','block','contact','reopen'].includes(action) && !reportAccessAction(action))) fail(400,'Choose a valid moderation action.');
      const result = await transaction(async (db) => {
        const { rows: [r] } = await db.query('SELECT * FROM chat_reports WHERE id=$1 FOR UPDATE', [data.id]);
        if (!r) fail(404,'Report not found.');
        if (reportAccessAction(action)) return moderateReportedAccount(async (sql, args) => (await db.query(sql,args)).rows, {
          source:'chat', id:r.id, uid:r.reported_id, actor:claims.uid, action, days:data.days, reason:data.reason
        });
        if (action === 'contact') {
          const role = data.recipient;
          const recipient = role === 'reporter' ? r.reporter_id : role === 'reported' ? r.reported_id : null;
          const body = typeof data.body === 'string' && data.body.length <= 1200 ? clean(data.body,1200) : '';
          if (!recipient || !body) fail(400,'Choose a report participant and write a message under 1,200 characters.');
          const { rows: [existing] } = await db.query('SELECT ticket_id::text FROM chat_report_contacts WHERE report_id=$1 AND recipient_role=$2', [r.id,role]);
          if (existing) return { ticket: existing.ticket_id, existing: true };
          const { rows: [ticket] } = await db.query(`INSERT INTO support_tickets(user_id,email,topic,priority,subject,status)
            VALUES($1,'','Grievance','Normal','Message from LedgerLine Support','in_progress') RETURNING id::text`, [recipient]);
          await db.query("INSERT INTO support_ticket_messages(ticket_id,author,body) VALUES($1,'admin',$2)", [ticket.id,body]);
          await db.query('INSERT INTO chat_report_contacts(report_id,recipient_role,ticket_id) VALUES($1,$2,$3)', [r.id,role,ticket.id]);
          // A generic in-app notice, with no email/push and no evidence or reporter details.
          await db.query(`INSERT INTO notifications(user_id,kind,category,title,body,target_url)
            VALUES($1,'account',4,'LedgerLine Support sent you a message','Open My tickets to read and reply.',$2)`, [recipient,'/tickets?ticket='+ticket.id]);
          await audit(db,claims.uid,'report_contacted',r.id,{ recipient: role, ticket: ticket.id });
          return { ticket: ticket.id };
        }
        if (action === 'reopen') {
          if (r.status === 'open') fail(409, 'This report is already open.');
          try {
            await db.query("UPDATE chat_reports SET status='open',handled_at=NULL WHERE id=$1", [r.id]);
          } catch (error) {
            if (error.code === '23505') fail(409, 'Another open report already covers this chat or message.');
            throw error;
          }
          await audit(db, claims.uid, 'report_reopened', r.id, { previousStatus: r.status });
          return { status: 'open' };
        }
        if (action === 'restore_message') {
          const { rowCount } = await db.query(`UPDATE chat_messages g SET deleted_at=NULL
            WHERE g.id=$1 AND g.conversation_id=$2 AND EXISTS (
              SELECT 1 FROM admin_audit_log a WHERE a.action='chat_report_message_hidden' AND a.target=$3
              AND a.detail->>'messageId'=g.id::text AND a.detail->>'stamp'=extract(epoch FROM g.deleted_at)::text)`,
            [r.message_id,r.conversation_id,String(r.id)]);
          if (!rowCount) fail(409,'This report did not hide the current message, or the message was unsent or permanently removed.');
          await audit(db,claims.uid,'report_message_restored',r.id,{ messageId:String(r.message_id) });
          return { status:r.status };
        }
        if (r.status !== 'open') fail(409,'This report is already closed.');
        if (action === 'remove') {
          if (!r.message_id) fail(400,'Only an individually reported message can be removed here.');
          const { rows: [hidden] } = await db.query(`UPDATE chat_messages SET deleted_at=clock_timestamp()
            WHERE id=$1 AND conversation_id=$2 AND deleted_at IS NULL RETURNING extract(epoch FROM deleted_at)::text AS stamp`,
            [r.message_id,r.conversation_id]);
          if (!hidden) fail(409,'The reported message is no longer visible.');
          await audit(db,claims.uid,'report_message_hidden',r.id,{ messageId:String(r.message_id), stamp:hidden.stamp });
        }
        if (action === 'block') {
          if (!r.reported_id) fail(400,'There is no reported account to block.');
          await db.query('INSERT INTO chat_blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [r.reporter_id,r.reported_id]);
        }
        const status = action === 'dismiss' ? 'dismissed' : 'actioned';
        await db.query('UPDATE chat_reports SET status=$2,handled_at=now() WHERE id=$1', [r.id,status]);
        if (action !== 'remove') await audit(db,claims.uid,'report_'+({ dismiss:'dismissed',resolve:'resolved',remove:'message_removed',block:'dm_blocked' })[action],r.id,{ status });
        return { status };
      });
      return send(response, 200, { ok:true,...result });
    } catch (error) {
      if (error?.status) return send(response,error.status,{error:error.message});
      throw error;
    }
  }

  return { handler, admin, touch };
}
