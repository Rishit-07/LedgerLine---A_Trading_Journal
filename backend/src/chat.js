/* Messages: one-to-one chats and small groups between people who are already connected.
   Rules (also written on the page):
   - You can only start a chat with someone you are connected to (People) or who shares a club, space or mentor space with you.
   - A new chat is a request: the other person accepts or declines. Until then the sender can send three text messages.
   - Block and Report are always available. Reports copy the last messages so the admin account can review them.
   - Messages keep to process, not profit: no links, no money amounts. Files and voice notes are stored in the database,
     are small, and are deleted after 30 days. A chat disappears when the connection behind it ends.
   Updates arrive by the page asking again every few seconds. Messages are not end-to-end encrypted. */
import { readJson, send } from './http.js';
import { reviewer } from './mentor-verification.js';
import { sniff } from './support-tickets.js';

export const MAX_BODY = 2000, MAX_FILE = 3 * 1024 * 1024, MAX_VOICE = 1.5 * 1024 * 1024, MAX_VOICE_SECONDS = 120;
export const MAX_GROUP = 20, FILE_DAYS = 30, STORAGE_CAP = 30 * 1024 * 1024, REQUEST_TEXT_LIMIT = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUM = /^\d{1,15}$/;
const REASONS = ['spam', 'harassment', 'broker-promotion', 'profit-claims', 'other'];
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

/** Returns an error message if the text breaks the chat rules, else null. */
export function rejectText(text) {
  if (/(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|in|me|ly|app|xyz|info|biz|ru|tk|gg)\b|t\.me\/)/i.test(text)) return 'Links are not allowed in chats.';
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

export function createChat(pool, { authenticate, auth, notify = async () => null, now = () => Date.now() }) {
  const sendLog = new Map();           // uid -> recent send times, for the per-minute limit
  const searchLog = new Map();         // per-user history search rate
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
  const blockedBetween = async (db, a, b) => (await db.query('SELECT 1 FROM chat_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)', [a, b])).rowCount > 0;
  const nameOf = (alias) => `coalesce(nullif(${alias}.display_name,''),'A Ledgerline member')`;

  async function membership(db, id, uid) {
    if (!UUID.test(String(id ?? ''))) fail(404, 'Chat not found.');
    const { rows: [row] } = await db.query(`SELECT m.status, m.role, c.kind, c.title FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id WHERE m.conversation_id=$1 AND m.user_id=$2`, [id, uid]);
    if (!row) fail(404, 'Chat not found.');
    return row;
  }

  async function list(uid) {
    // A direct chat ends when the connection behind it does.
    await pool.query(`DELETE FROM chat_conversations c WHERE c.kind='direct' AND EXISTS (SELECT 1 FROM chat_members a JOIN chat_members b ON b.conversation_id=a.conversation_id AND b.user_id<>a.user_id
      WHERE a.conversation_id=c.id AND a.user_id=$1 AND NOT ${CONNECTED('a.user_id', 'b.user_id')})`, [uid]);
    const { rows } = await pool.query(`
      SELECT c.id::text, c.kind, m.status, m.role, m.muted, m.pinned_at, c.last_message_at,
        CASE WHEN c.kind='group' THEN c.title ELSE (SELECT ${nameOf('p')} FROM chat_members o LEFT JOIN user_profile p ON p.user_id=o.user_id WHERE o.conversation_id=c.id AND o.user_id<>$1 LIMIT 1) END AS title,
        (SELECT count(*)::int FROM chat_members o WHERE o.conversation_id=c.id) AS members,
        (SELECT count(*)::int FROM chat_messages g WHERE g.conversation_id=c.id AND g.id>m.last_read_id AND g.sender_id IS DISTINCT FROM $1 AND g.deleted_at IS NULL AND g.kind<>'system') AS unread,
        (SELECT CASE WHEN g.deleted_at IS NOT NULL THEN 'Message deleted' WHEN g.kind='voice' THEN 'Voice message' WHEN g.kind='file' THEN 'File' ELSE left(g.body,80) END FROM chat_messages g WHERE g.conversation_id=c.id ORDER BY g.id DESC LIMIT 1) AS preview,
        (SELECT o.user_id FROM chat_members o WHERE o.conversation_id=c.id AND o.user_id<>$1 AND c.kind='direct' LIMIT 1) AS other,
        CASE WHEN c.kind='direct' THEN (SELECT encode(p.profile_picture,'base64') FROM chat_members o LEFT JOIN user_profile p ON p.user_id=o.user_id WHERE o.conversation_id=c.id AND o.user_id<>$1 LIMIT 1) END AS avatar
      FROM chat_members m JOIN chat_conversations c ON c.id=m.conversation_id
      WHERE m.user_id=$1
      ORDER BY (m.pinned_at IS NOT NULL) DESC, m.pinned_at DESC NULLS LAST, c.last_message_at DESC LIMIT 200`, [uid]);
    const { rows: [total] } = await pool.query(`SELECT count(*)::int AS n FROM chat_messages g JOIN chat_members m ON m.conversation_id=g.conversation_id AND m.user_id=$1 AND m.status='active'
      WHERE g.id>m.last_read_id AND g.sender_id IS DISTINCT FROM $1 AND g.deleted_at IS NULL AND g.kind<>'system'`, [uid]);
    return { chats: rows.map((r) => ({ ...r, active: r.kind === 'direct' ? isOnline(r.other) : false })), unread: total.n };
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

  async function history(uid, id, mode, value) {
    const me = await membership(pool, id, uid);
    if (me.status !== 'active') fail(403, 'Accept this request to browse message history.');
    if (me.kind === 'direct') {
      const { rows: [other] } = await pool.query('SELECT user_id FROM chat_members WHERE conversation_id=$1 AND user_id<>$2', [id, uid]);
      if (!other || await blockedBetween(pool, uid, other.user_id) || !await connected(pool, uid, other.user_id)) fail(404, 'Chat not found.');
    }
    if (mode === 'search') {
      const term = clean(value, 120);
      if (term.length < 2) fail(400, 'Enter at least two characters.');
      if (limited(searchLog, uid, 24, 60_000)) fail(429, 'Wait a moment before searching again.');
      const { rows } = await pool.query(`SELECT g.id::text, ${nameOf('p')} AS sender, g.body, g.created_at
        FROM chat_messages g LEFT JOIN user_profile p ON p.user_id=g.sender_id
        WHERE g.conversation_id=$1 AND g.deleted_at IS NULL AND g.kind<>'system'
          AND strpos(lower(g.body), lower($2)) > 0 ORDER BY g.id DESC LIMIT 31`, [id, term]);
      return { results: rows.slice(0, 30), more: rows.length > 30 };
    }
    if (!NUM.test(String(value ?? ''))) fail(400, 'Choose a valid message.');
    if (mode === 'around') {
      const { rowCount } = await pool.query("SELECT 1 FROM chat_messages WHERE id=$1 AND conversation_id=$2 AND deleted_at IS NULL AND kind<>'system'", [value, id]);
      if (!rowCount) fail(404, 'Message no longer available.');
    }
    return messagePage(id, { [mode]: value }, await canReply());
  }

  async function messagePage(id, { after = '0', before, around }, repliesEnabled) {
    const select = `
      SELECT g.id::text, g.kind, g.sender_id, ${nameOf('p')} AS sender, CASE WHEN g.deleted_at IS NULL THEN g.body END AS body, g.deleted_at IS NOT NULL AS deleted, g.created_at,
        f.id::text AS file_id, f.name AS file_name, f.mime AS file_mime, f.size AS file_size, f.seconds, (f.data IS NOT NULL) AS file_ready
        ${repliesEnabled ? `, CASE WHEN g.deleted_at IS NULL AND q.id IS NOT NULL THEN
          json_build_object('id',q.id::text,'deleted',q.deleted_at IS NOT NULL,
            'sender',CASE WHEN q.deleted_at IS NULL THEN ${nameOf('qp')} END,
            'body',CASE WHEN q.deleted_at IS NULL THEN left(q.body,160) END,
            'kind',CASE WHEN q.deleted_at IS NULL THEN q.kind END) END AS reply` : ''}
      FROM chat_messages g LEFT JOIN user_profile p ON p.user_id=g.sender_id LEFT JOIN chat_files f ON f.message_id=g.id AND g.deleted_at IS NULL
      ${repliesEnabled ? 'LEFT JOIN chat_messages q ON q.id=g.reply_to AND q.conversation_id=g.conversation_id LEFT JOIN user_profile qp ON qp.user_id=q.sender_id' : ''}`;
    if (around) {
      const older = await pool.query(select + ' WHERE g.conversation_id=$1 AND g.id<=$2 ORDER BY g.id DESC LIMIT 31', [id, around]);
      const newer = await pool.query(select + ' WHERE g.conversation_id=$1 AND g.id>$2 ORDER BY g.id ASC LIMIT 31', [id, around]);
      return { messages: [...older.rows.slice(0, 30).reverse(), ...newer.rows.slice(0, 30)], hasOlder: older.rows.length > 30 };
    }
    const { rows } = await pool.query(select + ` WHERE g.conversation_id=$1 AND g.id ${before ? '<' : '>'} $2 ORDER BY g.id DESC LIMIT 61`,
      [id, before ?? (NUM.test(String(after)) ? after : '0')]);
    return { messages: rows.slice(0, 60).reverse(), hasOlder: rows.length > 60 };
  }

  async function thread(uid, id, after) {
    const me = await membership(pool, id, uid), repliesEnabled = me.status === 'active' && await canReply();
    const { messages, hasOlder } = await messagePage(id, { after: after ?? '0' }, repliesEnabled);
    const { rows: members } = await pool.query(`SELECT m.user_id AS uid, ${nameOf('p')} AS name, encode(p.profile_picture,'base64') AS avatar, m.role, m.status FROM chat_members m LEFT JOIN user_profile p ON p.user_id=m.user_id WHERE m.conversation_id=$1 ORDER BY m.joined_at`, [id]);
    if (me.status === 'active' && messages.length) await pool.query('UPDATE chat_members SET last_read_id=GREATEST(last_read_id,$3) WHERE conversation_id=$1 AND user_id=$2', [id, uid, messages[messages.length - 1].id]);
    const other = me.kind === 'direct' ? members.find((m) => m.uid !== uid) : null;
    return { id, kind: me.kind, status: me.status, role: me.role, title: me.kind === 'group' ? me.title : other?.name ?? 'Chat', avatar: me.kind === 'group' ? null : other?.avatar ?? null, members: members.map((m) => ({ ...m, you: m.uid === uid, active: m.uid === uid ? true : isOnline(m.uid) })), messages, hasOlder, repliesEnabled, requestLimit: REQUEST_TEXT_LIMIT };
  }

  async function post(db, uid, id, { kind, body, file, replyTo }) {
    const me = await membership(db, id, uid);
    const { rows: [conv] } = await db.query('SELECT kind FROM chat_conversations WHERE id=$1 FOR UPDATE', [id]);
    const { rows: others } = await db.query('SELECT user_id, status, muted FROM chat_members WHERE conversation_id=$1 AND user_id<>$2', [id, uid]);
    if (conv.kind === 'direct') {
      if (!others.length) fail(403, 'This chat has ended.');
      if (await blockedBetween(db, uid, others[0].user_id)) fail(403, 'You cannot message this person.');
      if (!(await connected(db, uid, others[0].user_id))) fail(403, 'You are no longer connected to this person.');
    }
    if (me.status === 'request') fail(403, 'Accept this request to reply.');
    if (conv.kind === 'direct' && others[0]?.status === 'request') {
      if (kind !== 'text') fail(403, 'Files and voice messages can be sent once they accept.');
      const { rows: [n] } = await db.query(`SELECT count(*)::int AS n FROM chat_messages WHERE conversation_id=$1 AND sender_id=$2 AND kind='text'`, [id, uid]);
      if (n.n >= REQUEST_TEXT_LIMIT) fail(403, 'Wait for them to accept before sending more.');
    }
    if (limited(sendLog, uid, 30, 60_000)) fail(429, 'You are sending messages very quickly. Wait a moment.');
    if (replyTo) {
      const { rowCount } = await db.query("SELECT 1 FROM chat_messages WHERE id=$1 AND conversation_id=$2 AND deleted_at IS NULL AND kind<>'system'", [replyTo, id]);
      if (!rowCount) fail(404, 'The original message is no longer available.');
    }
    const { rows: [msg] } = replyTo
      ? await db.query('INSERT INTO chat_messages(conversation_id,sender_id,kind,body,reply_to) VALUES($1,$2,$3,$4,$5) RETURNING id::text', [id, uid, kind, body || null, replyTo])
      : await db.query('INSERT INTO chat_messages(conversation_id,sender_id,kind,body) VALUES($1,$2,$3,$4) RETURNING id::text', [id, uid, kind, body || null]);
    if (file) await db.query('INSERT INTO chat_files(message_id,name,mime,size,seconds,data) VALUES($1,$2,$3,$4,$5,$6)', [msg.id, file.name, file.mime, file.bytes.length, file.seconds ?? null, file.bytes]);
    await db.query('UPDATE chat_conversations SET last_message_at=now() WHERE id=$1', [id]);
    await db.query('UPDATE chat_members SET last_read_id=$3 WHERE conversation_id=$1 AND user_id=$2', [id, uid, msg.id]);
    return { id: msg.id, recipients: others.filter((o) => !o.muted).map((o) => o.user_id) };
  }

  const tell = async (uid, id, from) => {
    const { rows: [p] } = await pool.query("SELECT coalesce(nullif(display_name,''),'Someone') AS n FROM user_profile WHERE user_id=$1", [from]).catch(() => ({ rows: [] }));
    return notify(uid, 'community', { title: (p?.n ?? 'Someone') + ' sent you a message', body: 'Open Messages to read it.', target: '/messages', actor: from, dedupe: 'chat:' + id + ':' + new Date(now()).toISOString().slice(0, 13) });
  };

  async function actions(request, response, claims, data) {
    const uid = claims.uid, action = String(data.action ?? '');
    if (action === 'ping') return send(response, 200, { ok: true });
    const transaction = async (work) => {
      const db = await pool.connect();
      try { await db.query('BEGIN'); const out = await work(db); await db.query('COMMIT'); return out; }
      catch (error) { await db.query('ROLLBACK').catch(() => {}); throw error; }
      finally { db.release(); }
    };

    if (action === 'start') {
      const other = clean(data.uid, 128);
      if (!other || other === uid) fail(400, 'Choose who to message.');
      if (!(await connected(pool, uid, other))) fail(403, 'You can message people you are connected to or share a club or space with.');
      if (await blockedBetween(pool, uid, other)) fail(403, 'You cannot message this person.');
      const key = [uid, other].sort().join(':');
      const found = (await pool.query('SELECT id::text FROM chat_conversations WHERE direct_key=$1', [key])).rows[0];
      if (found) return send(response, 200, { id: found.id });
      if (limited(startLog, uid, 10, 86_400_000)) fail(429, 'You have started a lot of chats today. Try again tomorrow.');
      const id = await transaction(async (db) => {
        const { rows: [c] } = await db.query(`INSERT INTO chat_conversations(kind,direct_key,created_by) VALUES('direct',$1,$2) RETURNING id::text`, [key, uid]);
        await db.query(`INSERT INTO chat_members(conversation_id,user_id,role,status) VALUES($1,$2,'member','active'),($1,$3,'member','request')`, [c.id, uid, other]);
        return c.id;
      });
      return send(response, 201, { id });
    }
    if (action === 'group_create') {
      const title = clean(data.title, 60);
      const ids = [...new Set((Array.isArray(data.members) ? data.members : []).map((x) => clean(x, 128)).filter((x) => x && x !== uid))];
      if (!title) fail(400, 'Give the group a name.');
      if (title && rejectText(title)) fail(400, rejectText(title));
      if (!ids.length || ids.length > MAX_GROUP - 1) fail(400, 'Choose between 1 and ' + (MAX_GROUP - 1) + ' people.');
      if (limited(startLog, uid, 10, 86_400_000)) fail(429, 'You have started a lot of chats today. Try again tomorrow.');
      for (const other of ids) {
        if (!(await connected(pool, uid, other)) || await blockedBetween(pool, uid, other)) fail(403, 'You can only add people you are connected to.');
      }
      const id = await transaction(async (db) => {
        const { rows: [c] } = await db.query(`INSERT INTO chat_conversations(kind,title,created_by) VALUES('group',$1,$2) RETURNING id::text`, [title, uid]);
        await db.query(`INSERT INTO chat_members(conversation_id,user_id,role,status) VALUES($1,$2,'owner','active')`, [c.id, uid]);
        for (const other of ids) await db.query(`INSERT INTO chat_members(conversation_id,user_id,role,status) VALUES($1,$2,'member','request')`, [c.id, other]);
        await db.query(`INSERT INTO chat_messages(conversation_id,kind,body) VALUES($1,'system','Group created')`, [c.id]);
        return c.id;
      });
      return send(response, 201, { id });
    }

    const id = data.id;
    if (action === 'send') {
      const kind = data.kind === 'voice' ? 'voice' : data.kind === 'file' ? 'file' : 'text';
      const body = clean(data.body, MAX_BODY);
      let file = null;
      if (kind === 'text') {
        if (!body) fail(400, 'Write a message first.');
      } else {
        if (typeof data.data !== 'string') fail(400, 'Choose a file.');
        const bytes = Buffer.from(data.data, 'base64');
        const name = clean(String(data.name ?? '').split(/[\\/]/).pop(), 120).replace(/[<>:"|?*]/g, '_') || (kind === 'voice' ? 'voice-message' : 'file');
        if (!bytes.length) fail(400, 'That file is empty.');
        if (bytes.length > (kind === 'voice' ? MAX_VOICE : MAX_FILE)) fail(413, kind === 'voice' ? 'Voice messages can be up to 1.5 MB.' : 'Files can be up to 3 MB each.');
        const mime = sniffChat(bytes, name, kind === 'voice');
        if (!mime) fail(415, kind === 'voice' ? 'That is not a supported voice recording.' : 'Send an image, a PDF, a Word, Excel or PowerPoint file, or a .txt or .csv file.');
        const seconds = kind === 'voice' ? Math.min(MAX_VOICE_SECONDS, Math.max(1, Math.round(Number(data.seconds) || 1))) : null;
        const { rows: [used] } = await pool.query(`SELECT coalesce(sum(f.size),0)::bigint AS n FROM chat_files f JOIN chat_messages g ON g.id=f.message_id WHERE g.sender_id=$1 AND f.data IS NOT NULL`, [uid]);
        if (Number(used.n) + bytes.length > STORAGE_CAP) fail(413, 'You have used your file space for the last ' + FILE_DAYS + ' days. Files are removed automatically after that.');
        file = { name, mime, bytes, seconds };
      }
      if (body && rejectText(body)) fail(400, rejectText(body));
      const replyTo = data.replyTo == null ? null : String(data.replyTo);
      if (replyTo !== null) {
        if (!NUM.test(replyTo)) fail(400, 'Choose a valid message to reply to.');
        if (!await canReply()) fail(409, 'Replies are not available yet. You can still send a regular message.');
      }
      const out = await transaction((db) => post(db, uid, id, { kind, body, file, replyTo }));
      for (const other of out.recipients) tell(other, id, uid).catch(() => {});
      return send(response, 201, { id: out.id });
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
      if (rejectText(title)) fail(400, rejectText(title));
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
    if (action === 'delete_message') {
      await membership(pool, id, uid);
      if (!NUM.test(String(data.message ?? ''))) fail(404, 'Message not found.');
      const { rowCount } = await pool.query(`UPDATE chat_messages SET deleted_at=now(), body=NULL WHERE id=$1 AND conversation_id=$2 AND sender_id=$3 AND deleted_at IS NULL AND kind<>'system'`, [data.message, id, uid]);
      if (!rowCount) fail(404, 'Message not found.');
      await pool.query('UPDATE chat_files SET data=NULL WHERE message_id=$1', [data.message]);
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
      const target = NUM.test(String(data.message ?? '')) ? (await pool.query('SELECT sender_id FROM chat_messages WHERE id=$1 AND conversation_id=$2', [data.message, id])).rows[0]?.sender_id : null;
      const reported = target ?? (clean(data.uid, 128) || null);
      const { rows: recent } = await pool.query(`SELECT g.id::text, g.sender_id, g.kind, g.body, g.created_at FROM chat_messages g WHERE g.conversation_id=$1 AND g.deleted_at IS NULL AND g.kind<>'system' ORDER BY g.id DESC LIMIT 15`, [id]);
      const { rowCount } = await pool.query(`SELECT 1 FROM chat_reports WHERE reporter_id=$1 AND conversation_id=$2 AND status='open'`, [uid, id]);
      if (rowCount) return send(response, 200, { ok: true });
      await pool.query('INSERT INTO chat_reports(conversation_id,reporter_id,reported_id,reason,note,excerpt) VALUES($1,$2,$3,$4,$5,$6)', [id, uid, reported && reported !== uid ? reported : null, reason, note, JSON.stringify(recent.reverse())]);
      return send(response, 201, { ok: true });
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
        if (url.searchParams.has('unread')) return send(response, 200, { unread: (await list(claims.uid)).unread });
        const file = url.searchParams.get('file');
        if (file !== null) {
          if (!NUM.test(file)) fail(404, 'File not found.');
          const { rows: [f] } = await pool.query(`SELECT f.name,f.mime,f.data FROM chat_files f JOIN chat_messages g ON g.id=f.message_id JOIN chat_members m ON m.conversation_id=g.conversation_id AND m.user_id=$2 AND m.status='active' WHERE f.id=$1 AND g.deleted_at IS NULL`, [file, claims.uid]);
          if (!f) fail(404, 'File not found.');
          if (!f.data) fail(410, 'This file was removed after ' + FILE_DAYS + ' days.');
          return send(response, 200, { name: f.name, type: f.mime, data: Buffer.from(f.data).toString('base64') });
        }
        const id = url.searchParams.get('id');
        if (id) for (const mode of ['search', 'before', 'around']) {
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

  /* Admin: GET lists reports with the copied messages; POST {id, status:'dismissed'|'actioned'}. */
  async function admin(request, response) {
    const claims = await authenticate(request, response);
    if (!claims) return;
    if (!(await reviewer(claims, auth))) return send(response, 403, { error: 'Not allowed.' });
    if (request.method === 'GET') {
      const { rows } = await pool.query(`SELECT r.id::text, r.conversation_id::text AS conversation, r.reason, r.note, r.status, r.excerpt, r.created_at,
        ${nameOf('a')} AS reporter, ${nameOf('b')} AS reported, r.reported_id
        FROM chat_reports r LEFT JOIN user_profile a ON a.user_id=r.reporter_id LEFT JOIN user_profile b ON b.user_id=r.reported_id
        ORDER BY (r.status='open') DESC, r.id DESC LIMIT 100`);
      return send(response, 200, { reports: rows });
    }
    const { data, error } = await readJson(request, 2048);
    if (error || !NUM.test(String(data?.id ?? '')) || !['dismissed', 'actioned'].includes(data?.status)) return send(response, 400, { error: 'Enter a valid request.' });
    if (data.status === 'actioned' && data.block === true) {
      await pool.query(`INSERT INTO chat_blocks(blocker_id,blocked_id) SELECT r.reporter_id,r.reported_id FROM chat_reports r WHERE r.id=$1 AND r.reported_id IS NOT NULL ON CONFLICT DO NOTHING`, [data.id]);
    }
    await pool.query('UPDATE chat_reports SET status=$2, handled_at=now() WHERE id=$1', [data.id, data.status]);
    send(response, 200, { ok: true });
  }

  return { handler, admin, touch };
}
