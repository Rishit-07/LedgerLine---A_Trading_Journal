import { prepareRasterAttachment } from './raster-attachment.js';
/* Support tickets: the help form creates one, the user follows it under "My tickets",
   and the reviewer/admin account answers and resolves them. The team inbox still gets an email. */
import { isEmail, readJson, send } from './http.js';
import { reviewer } from './mentor-verification.js';
import { ticketContext } from './ticket-context.js';

export const inbox = 'ledgerline.team@gmail.com';
export const topics = ['Bug', 'Billing', 'Feature idea', 'Data request', 'Grievance'];
const priorities = ['Low', 'Normal', 'Urgent'];
const statuses = ['open', 'in_progress', 'resolved'];
const text = (value) => typeof value === 'string' ? value.trim() : '';
const clean = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
export const reference = (id) => 'LL-' + id;

/* Only these technical details are kept, each as short plain text, whatever the browser sends. */
const DIAGNOSTIC_FIELDS = {
  page: 160, appVersion: 40, userAgent: 300, platform: 60, language: 20, timezone: 60, screen: 30, viewport: 30,
  pixelRatio: 10, theme: 20, online: 10, connection: 30, cookiesEnabled: 10, touch: 10, referrer: 160,
  pageTitle: 120, heading: 120, queryKeys: 120, scrolled: 12,
};
// Short lists the browser keeps while the person works: what they last did, requests that failed, and messages shown on the page.
const DIAGNOSTIC_LISTS = { trail: [15, 120], failedRequests: [6, 120], pageNotes: [6, 160] };
export function cleanDiagnostics(raw) {
  const out = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, max] of Object.entries(DIAGNOSTIC_FIELDS)) {
      if (raw[key] !== undefined && raw[key] !== null) out[key] = clean(raw[key], max);
    }
    if (Array.isArray(raw.recentErrors)) out.recentErrors = raw.recentErrors.slice(-5).map((item) => clean(item, 240));
    for (const [key, [count, max]] of Object.entries(DIAGNOSTIC_LISTS)) {
      if (Array.isArray(raw[key])) out[key] = raw[key].slice(-count).map((item) => clean(item, max));
    }
  }
  return out;
}
const diagnosticLines = (diagnostics) => Object.entries(diagnostics).map(([key, value]) =>
  key + ': ' + (Array.isArray(value) ? (value.length ? '\n  - ' + value.join('\n  - ') : 'none') : value)).join('\n');

const forbid = (status, message) => { throw Object.assign(new Error(message), { status }); };
const idFrom = (value) => /^\d{1,15}$/.test(String(value ?? '')) ? String(value) : null;


/* Attachments: images, PDF and plain text only. The type is decided from the file's own bytes, never from what the browser says. */
export const MAX_FILE_BYTES = 3 * 1024 * 1024, MAX_FILES_PER_TICKET = 8;
export function sniff(bytes, name) {
  const starts = (...sig) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  if (/\.txt$/i.test(name) && !bytes.includes(0)) return 'text/plain';
  return null;
}
const fileName = (value) => clean(String(value ?? '').split(/[\\/]/).pop(), 120).replace(/[<>:"|?*]/g, '_') || 'attachment';
const filesOf = async (pool, id) => (await pool.query('SELECT id::text,author,name,mime,size,created_at FROM support_ticket_files WHERE ticket_id=$1 ORDER BY id', [id])).rows;

export function createTicketApi(pool, mailConfig, { authenticate, identify, auth, notify = async () => null }) {
  let windowEnds = 0;
  let attempts = 0;
  const attemptsByEmail = new Map();

  async function mail(message) {
    if (!mailConfig?.transporter) return false;
    try {
      const result = await mailConfig.transporter.sendMail({ from: mailConfig.from, ...message });
      return Array.isArray(result?.accepted) ? result.accepted.length > 0 : true;
    } catch {
      console.error('A support email could not be delivered.');
      return false;
    }
  }

  const wrap = (work) => async (request, response) => {
    try {
      await work(request, response);
    } catch (error) {
      if (error?.status) return send(response, error.status, { error: error.message });
      throw error;
    }
  };

  async function readBody(request, max = 16384) {
    const { error, data } = await readJson(request, max);
    if (error || !data || typeof data !== 'object') forbid(error ?? 400, 'Enter a valid request.');
    return data;
  }

  /* POST /api/support — open a ticket. Works for visitors too; signed-in users get it linked to their account. */
  const create = wrap(async (request, response) => {
    const data = await readBody(request);
    const claims = await identify(request);
    await openTicket(request, response, data, claims);
  });

  async function openTicket(request, response, data, claims) {
    const email = claims ? String(claims.email).toLowerCase() : text(data.email).toLowerCase();
    const subject = text(data.subject);
    const message = text(data.message);
    const { topic, priority } = data;
    if (!isEmail(email) || !subject || subject.length > 100 || /[\r\n]/.test(subject) ||
      !message || message.length > 1200 || !topics.includes(topic) || !priorities.includes(priority)) {
      return send(response, 400, { error: 'Check the email address, subject, and message.' });
    }
    const now = Date.now();
    if (now >= windowEnds) { windowEnds = now + 60 * 60_000; attempts = 0; attemptsByEmail.clear(); }
    const personal = attemptsByEmail.get(email) ?? 0;
    if (attempts >= 30 || personal >= 5) {
      response.setHeader('Retry-After', String(Math.ceil((windowEnds - now) / 1000)));
      return send(response, 429, { error: 'Too many requests. Try again later or email ' + inbox + '.' });
    }
    attempts++;
    attemptsByEmail.set(email, personal + 1);

    const diagnostics = data.diagnostics === undefined ? {} : cleanDiagnostics(data.diagnostics);
    if (Object.keys(diagnostics).length) {
      diagnostics.serverSeenAgent = clean(request.headers['user-agent'], 300);
      diagnostics.signedIn = claims ? 'yes' : 'no';
    }
    let ticket;
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      if (claims) {
        const known = await db.query('SELECT created_at FROM ledgerline_accounts WHERE firebase_uid=$1', [claims.uid]);
        if (known.rows[0]) diagnostics.accountCreated = new Date(known.rows[0].created_at).toISOString().slice(0, 10);
      }
      ticket = (await db.query(
        `INSERT INTO support_tickets(user_id,email,topic,priority,subject,diagnostics)
         VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
        [claims && diagnostics.accountCreated ? claims.uid : null, email, topic, priority, subject, JSON.stringify(diagnostics)])).rows[0];
      await db.query('INSERT INTO support_ticket_messages(ticket_id,author,body) VALUES($1,$2,$3)', [ticket.id, 'user', message]);
      await db.query('COMMIT');
    } catch {
      await db.query('ROLLBACK').catch(() => {});
      console.error('A support ticket could not be saved.');
      return send(response, 503, { error: 'We couldn’t save your ticket. Try again, or email ' + inbox + '.' });
    } finally {
      db.release();
    }
    const ref = reference(ticket.id);
    const details = Object.keys(diagnostics).length ? '\n\n--- Technical details (sent with the user’s consent) ---\n' + diagnosticLines(diagnostics) : '';
    const emailed = await mail({
      to: inbox, replyTo: { address: email },
      subject: `[Ledgerline Support • ${topic}] ${ref}: ${subject}`,
      text: `Ticket: ${ref}\nReply email: ${email}\nTopic: ${topic}\nPriority: ${priority}\nSigned in: ${claims ? 'yes' : 'no'}\n\n${message}${details}`,
    });
    if (emailed) {
      await mail({
        to: email, replyTo: { address: inbox },
        subject: `We got your request (${ref})`,
        text: `Hi,\n\nThanks for contacting Ledgerline. Your ticket reference is ${ref}.\nWe will reply by email, and signed-in users can follow it under Help → My tickets.\nFor further queries write to ${inbox} and quote ${ref}.\n\n— Ledgerline Support`,
      });
    }
    send(response, 200, { sent: true, ref, id: String(ticket.id) });
  }

  /* GET/POST /api/tickets — the signed-in user's own tickets. */
  const mine = wrap(async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET') {
      const id = url.searchParams.get('id');
      if (!id) {
        const { rows } = await pool.query(
          `SELECT id::text,subject,topic,priority,status,created_at,updated_at FROM support_tickets
           WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 50`, [claims.uid]);
        return send(response, 200, { inbox, items: rows.map((row) => ({ ...row, ref: reference(row.id) })) });
      }
      if (!idFrom(id)) return send(response, 404, { error: 'Ticket not found.' });
      const { rows: [row] } = await pool.query(
        'SELECT id::text,subject,topic,priority,status,created_at,updated_at,resolved_at FROM support_tickets WHERE id=$1 AND user_id=$2', [id, claims.uid]);
      if (!row) return send(response, 404, { error: 'Ticket not found.' });
      const messages = (await pool.query('SELECT author,body,created_at FROM support_ticket_messages WHERE ticket_id=$1 ORDER BY id', [id])).rows;
      const solved = (await pool.query('SELECT solved FROM support_tickets WHERE id=$1', [id]).catch(() => ({ rows: [] }))).rows[0]?.solved ?? null;
      return send(response, 200, { inbox, ticket: { ...row, ref: reference(row.id), solved }, messages, files: await filesOf(pool, id) });
    }
    const data = await readBody(request, 16384);
    if (data.action === 'create') return openTicket(request, response, data, claims);
    if (data.action === 'feedback') {
      const ticketId = idFrom(data.id);
      if (!ticketId || typeof data.solved !== 'boolean') return send(response, 400, { error: 'Choose yes or no.' });
      try {
        const { rows: [done] } = await pool.query(
          `UPDATE support_tickets SET solved=$3, solved_at=now(),
             status=CASE WHEN $3 THEN status ELSE 'open' END, resolved_at=CASE WHEN $3 THEN resolved_at END, updated_at=now()
           WHERE id=$1 AND user_id=$2 AND status='resolved' RETURNING id`, [ticketId, claims.uid, data.solved]);
        if (!done) return send(response, 404, { error: 'That ticket is not resolved, or is not yours.' });
        if (!data.solved) await pool.query("INSERT INTO support_ticket_messages(ticket_id,author,body) VALUES($1,'user','This is not fixed yet.')", [ticketId]);
      } catch { return send(response, 503, { error: 'Feedback is not available right now. Reply to the ticket instead.' }); }
      return send(response, 200, { saved: true, reopened: !data.solved });
    }
    const id = idFrom(data.id);
    const body = text(data.body);
    if (!id || !body || body.length > 1200) return send(response, 400, { error: 'Write a message under 1,200 characters.' });
    let inAppOnly = false;
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const { rows: [row] } = await db.query('SELECT id,email FROM support_tickets WHERE id=$1 AND user_id=$2 FOR UPDATE', [id, claims.uid]);
      if (!row) { await db.query('ROLLBACK'); return send(response, 404, { error: 'Ticket not found.' }); }
      inAppOnly = !row.email;
      const { rows: [count] } = await db.query('SELECT count(*)::int AS n FROM support_ticket_messages WHERE ticket_id=$1', [id]);
      if (count.n >= 60) { await db.query('ROLLBACK'); return send(response, 429, { error: 'This conversation is long. Email ' + inbox + ' and quote ' + reference(id) + '.' }); }
      await db.query('INSERT INTO support_ticket_messages(ticket_id,author,body) VALUES($1,$2,$3)', [id, 'user', body]);
      await db.query("UPDATE support_tickets SET status=CASE WHEN status='resolved' THEN 'open' ELSE status END, resolved_at=NULL, updated_at=now() WHERE id=$1", [id]);
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db.release();
    }
    if (!inAppOnly) await mail({ to: inbox, replyTo: { address: claims.email }, subject: `[Ledgerline Support] ${reference(id)}: new reply`, text: `${reference(id)} from ${claims.email}:\n\n${body}` });
    send(response, 200, { saved: true });
  });

  /* GET/POST /api/ticket-admin — the reviewer/admin account only. */
  const admin = wrap(async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    if (!await reviewer(claims, auth)) return send(response, 403, { error: 'Admin access required.' });
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET') {
      const id = url.searchParams.get('id');
      if (url.searchParams.get('summary') === '1') {
        const q = async (sql) => (await pool.query(sql)).rows;
        const [pages, topics30, failing, answers, response_time] = await Promise.all([
          q(`SELECT coalesce(diagnostics->>'page','(no page shared)') AS page, count(*)::int AS n, count(*) FILTER (WHERE status<>'resolved')::int AS open
             FROM support_tickets WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY n DESC LIMIT 8`),
          q(`SELECT topic, count(*)::int AS n FROM support_tickets WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY n DESC`),
          q(`SELECT regexp_replace(f, '^[0-9:]+ ', '') AS call, count(*)::int AS n FROM support_tickets t,
             LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(t.diagnostics->'failedRequests')='array' THEN t.diagnostics->'failedRequests' ELSE '[]'::jsonb END) f
             WHERE t.created_at > now() - interval '30 days' GROUP BY 1 ORDER BY n DESC LIMIT 8`),
          q(`SELECT count(*) FILTER (WHERE solved)::int AS fixed, count(*) FILTER (WHERE solved = false)::int AS not_fixed FROM support_tickets WHERE solved_at > now() - interval '30 days'`).catch(() => []),
          q(`SELECT round(avg(extract(epoch FROM (a.first - t.created_at)) / 3600)::numeric, 1)::float AS hours FROM support_tickets t
             JOIN LATERAL (SELECT min(created_at) AS first FROM support_ticket_messages m WHERE m.ticket_id=t.id AND m.author='admin') a ON a.first IS NOT NULL
             WHERE t.created_at > now() - interval '30 days'`),
        ]);
        return send(response, 200, { pages, topics: topics30, failing, feedback: answers[0] ?? { fixed: 0, not_fixed: 0 }, firstReplyHours: response_time[0]?.hours ?? null });
      }
      if (!id) {
        const filter = url.searchParams.get('status');
        const { rows } = await pool.query(
          `SELECT t.id::text,email,subject,topic,priority,status,created_at,updated_at,(user_id IS NOT NULL) AS member,
             NOT EXISTS (SELECT 1 FROM support_ticket_messages m WHERE m.ticket_id=t.id AND m.author='admin') AS unanswered
           FROM support_tickets t WHERE ($1::text IS NULL OR status=$1)
           ORDER BY (status='resolved'), (priority='Urgent') DESC, updated_at DESC LIMIT 200`, [statuses.includes(filter) ? filter : null]);
        const { rows: counts } = await pool.query('SELECT status,count(*)::int AS n FROM support_tickets GROUP BY status');
        return send(response, 200, { inbox, items: rows.map((row) => ({ ...row, ref: reference(row.id) })), counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) });
      }
      if (!idFrom(id)) return send(response, 404, { error: 'Ticket not found.' });
      const { rows: [row] } = await pool.query(
        'SELECT id::text,email,subject,topic,priority,status,diagnostics,created_at,updated_at,resolved_at,user_id,(user_id IS NOT NULL) AS member FROM support_tickets WHERE id=$1', [id]);
      if (!row) return send(response, 404, { error: 'Ticket not found.' });
      const messages = (await pool.query('SELECT author,body,created_at FROM support_ticket_messages WHERE ticket_id=$1 ORDER BY id', [id])).rows;
      const { user_id: ownerId, ...shown } = row;
      const context = await ticketContext(pool, auth, { userId: ownerId, email: shown.email }).catch(() => ({ found: false }));
      if (context.found) await pool.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)',
        [claims.uid, 'ticket_view_context', reference(shown.id), JSON.stringify({ account: context.uid })]).catch(() => {});
      if (context.otherTickets) context.otherTickets = context.otherTickets.filter((t) => t.id !== String(id)).map((t) => ({ ...t, ref: reference(t.id) }));
      return send(response, 200, { ticket: { ...shown, ref: reference(shown.id) }, messages, files: await filesOf(pool, id), context });
    }
    const data = await readBody(request, 4096);
    const id = idFrom(data.id);
    const body = text(data.body);
    const action = data.action;
    if (!id || !['reply', 'status'].includes(action) || (action === 'status' && !statuses.includes(data.status)) ||
      (action === 'reply' && (!body || body.length > 2000 || (data.status !== undefined && !statuses.includes(data.status))))) {
      return send(response, 400, { error: 'Check the reply and status.' });
    }
    let ticket;
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      ticket = (await db.query('SELECT id,email,subject,status,user_id FROM support_tickets WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!ticket) { await db.query('ROLLBACK'); return send(response, 404, { error: 'Ticket not found.' }); }
      const next = action === 'status' ? data.status : (data.status ?? (ticket.status === 'open' ? 'in_progress' : ticket.status));
      if (action === 'reply') await db.query('INSERT INTO support_ticket_messages(ticket_id,author,body) VALUES($1,$2,$3)', [id, 'admin', body]);
      await db.query("UPDATE support_tickets SET status=$2, updated_at=now(), resolved_at=CASE WHEN $2='resolved' THEN now() END WHERE id=$1", [id, next]);
      await db.query('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)',
        [claims.uid, 'ticket_' + action, reference(id), JSON.stringify({ from: ticket.status, to: next })]);
      await db.query('COMMIT');
      ticket.next = next;
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db.release();
    }
    if (ticket.user_id && (action === 'reply' || ticket.next === 'resolved')) {
      await notify(ticket.user_id, 'account', {
        title: ticket.next === 'resolved' ? `${reference(id)} was marked resolved` : `Support replied to ${reference(id)}`,
        body: ticket.subject, target: '/tickets?ticket='+id, dedupe: `ticket:${id}:${Date.now()}`, inAppOnly: !ticket.email,
      });
    }
    let emailed = null;
    if (ticket.email && (action === 'reply' || (data.status === 'resolved' && ticket.status !== 'resolved'))) {
      const ref = reference(id);
      emailed = await mail({
        to: ticket.email, replyTo: { address: inbox },
        subject: `Re: ${ref} ${ticket.subject}`,
        text: `${body ? body + '\n\n' : ''}${ticket.next === 'resolved' ? `We have marked ${ref} as resolved. If it is not fixed, reply to this email or write to ${inbox} and it will reopen.\n\n` : ''}Ticket ${ref}. Further queries: ${inbox}\n— Ledgerline Support`,
      });
    }
    send(response, 200, { saved: true, status: ticket.next, emailed });
  });

  /* POST /api/ticket-files {ticket,name,data(base64)} adds a file; GET ?id= returns one. The customer who owns the ticket and the admin account only. */
  const files = wrap(async (request, response) => {
    const claims = await authenticate(request, response);
    if (!claims) return;
    const isAdmin = await reviewer(claims, auth);
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET') {
      const fileId = idFrom(url.searchParams.get('id'));
      if (!fileId) return send(response, 404, { error: 'File not found.' });
      const { rows: [file] } = await pool.query(
        `SELECT f.name,f.mime,f.data FROM support_ticket_files f JOIN support_tickets t ON t.id=f.ticket_id WHERE f.id=$1 AND ($3 OR t.user_id=$2)`, [fileId, claims.uid, isAdmin]);
      if (!file) return send(response, 404, { error: 'File not found.' });
      return send(response, 200, { name: file.name, type: file.mime, data: Buffer.from(file.data).toString('base64') });
    }
    const data = await readBody(request, 4.6 * 1024 * 1024);
    const ticketId = idFrom(data.ticket);
    if (!ticketId || typeof data.data !== 'string') return send(response, 400, { error: 'Choose a file to attach.' });
    let bytes = Buffer.from(data.data, 'base64');
    if (!bytes.length) return send(response, 400, { error: 'That file is empty.' });
    if (bytes.length > MAX_FILE_BYTES) return send(response, 413, { error: 'Files can be up to 3 MB each.' });
    const name = fileName(data.name);
    const mime = sniff(bytes, name);
    if (!mime) return send(response, 415, { error: 'Attach an image (PNG, JPG, GIF, WebP), a PDF, or a .txt file.' });
    if (mime.startsWith('image/')) {
      bytes = await prepareRasterAttachment(bytes, mime, MAX_FILE_BYTES);
      if (!bytes) return send(response, 415, { error: 'Choose a valid JPG, PNG, GIF or WebP image within the size limits.' });
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const { rows: [ticket] } = await db.query('SELECT id FROM support_tickets WHERE id=$1 AND ($3 OR user_id=$2) FOR UPDATE', [ticketId, claims.uid, isAdmin]);
      if (!ticket) { await db.query('ROLLBACK'); return send(response, 404, { error: 'Ticket not found.' }); }
      const { rows: [count] } = await db.query('SELECT count(*)::int AS n FROM support_ticket_files WHERE ticket_id=$1', [ticketId]);
      if (count.n >= MAX_FILES_PER_TICKET) { await db.query('ROLLBACK'); return send(response, 429, { error: 'A ticket can hold ' + MAX_FILES_PER_TICKET + ' files. Email ' + inbox + ' for more.' }); }
      const { rows: [saved] } = await db.query('INSERT INTO support_ticket_files(ticket_id,author,name,mime,size,data) VALUES($1,$2,$3,$4,$5,$6) RETURNING id::text',
        [ticketId, isAdmin ? 'admin' : 'user', name, mime, bytes.length, bytes]);
      await db.query("UPDATE support_tickets SET updated_at=now(), status=CASE WHEN $2 AND status='resolved' THEN 'open' ELSE status END WHERE id=$1", [ticketId, !isAdmin]);
      await db.query('COMMIT');
      send(response, 201, { id: saved.id, name, type: mime });
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  });

  return { create, mine, admin, files };
}
