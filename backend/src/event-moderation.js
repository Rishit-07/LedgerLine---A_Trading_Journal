import { moderateReportedAccount, reportAccessAction } from './report-account-moderation.js';
import { cleanText } from './events-core.js';

const categories = new Set(['spam', 'misleading', 'harassment', 'other']);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const fail = (status, message) => Object.assign(new Error(message), { status });

/** Called only after the member's event visibility has been checked, inside the event transaction. */
export async function submitEventReport(q, event, uid, data) {
  if (!categories.has(data.category)) throw fail(400, 'Choose a reason for reporting this event.');
  if (data.reason != null && (typeof data.reason !== 'string' || [...data.reason].length > 500))
    throw fail(400, 'Keep your explanation to 500 characters.');
  const reason = cleanText(data.reason ?? '', 500);
  if (data.category === 'other' && !reason) throw fail(400, 'Tell us why you are reporting this event.');
  const rows = await q(`INSERT INTO event_reports(event_id, reporter_id, event_title, category, reason)
    VALUES($1,$2,$3,$4,$5) ON CONFLICT(event_id, reporter_id) WHERE status='open' DO NOTHING RETURNING id`,
  [event.id, uid, event.title, data.category, reason]);
  return { reported: true, alreadyOpen: !rows.length };
}

/** Moderator-only list, bounded. No attendee or reporter identity; only the host account link. */
export async function eventReportQueue(q, params) {
  const status = params.get('status') ?? 'open';
  if (!['open', 'dismissed', 'resolved'].includes(status)) throw fail(400, 'Choose a report status.');
  const cursor = params.get('before');
  if (cursor && !uuid.test(cursor)) throw fail(400, 'Invalid report page.');
  const rows = await q(`SELECT r.id, r.event_title AS title, r.category, r.reason, r.status, r.created_at AS "createdAt",
      r.event_id IS NOT NULL AS "eventExists", e.excluded_from_discovery AS "excludedFromDiscovery", e.host_user_id AS "hostId",
      CASE WHEN e.visibility='public' THEN e.slug END AS "publicSlug"
    FROM event_reports r LEFT JOIN events e ON e.id = r.event_id
    WHERE r.status = $1 AND ($2::uuid IS NULL OR (r.created_at,r.id) <
      (SELECT created_at,id FROM event_reports WHERE id = $2::uuid))
    ORDER BY r.created_at DESC,r.id DESC LIMIT 26`, [status, cursor || null]);
  const reports = rows.slice(0, 25);
  return { reports, before: rows.length > 25 ? reports.at(-1).id : null };
}

/** Both the report decision and any event edit commit atomically with the admin audit entry. */
export async function reviewEventReport(q, uid, { action, id, reason, days }) {
  if (!uuid.test(id ?? '') || (!['dismiss', 'resolve', 'exclude', 'restore', 'reopen'].includes(action) && !reportAccessAction(action))) throw fail(400, 'Choose a report and action.');
  const [target] = await q('SELECT event_id FROM event_reports WHERE id=$1', [id]);
  if (!target) throw fail(404, 'Report not found.');
  // Lock in event then report order, matching the host-delete foreign-key update.
  if (target.event_id) await q('SELECT id FROM events WHERE id=$1 FOR UPDATE', [target.event_id]);
  const [report] = await q('SELECT event_id, status FROM event_reports WHERE id=$1 FOR UPDATE', [id]);
  if (!report) throw fail(404, 'Report not found.');
  if (reportAccessAction(action)) {
    const [event] = await q('SELECT host_user_id FROM events WHERE id=$1', [report.event_id]);
    return moderateReportedAccount(q, { source:'event', id, uid:event?.host_user_id, actor:uid, action, days, reason });
  }
  const visibility = action === 'exclude' || action === 'restore';
  if (visibility) {
    if (!report.event_id) throw fail(409, 'This event was deleted.');
    const [updated] = await q(`UPDATE events SET excluded_from_discovery=$2
      WHERE id=$1 AND excluded_from_discovery<>$2 RETURNING id`, [report.event_id, action === 'exclude']);
    if (!updated) throw fail(409, 'Event visibility already changed. Refresh the queue.');
  } else if (action === 'reopen') {
    if (report.status === 'open') throw fail(409, 'This report is already open.');
    try {
      await q("UPDATE event_reports SET status='open', reviewed_at=NULL WHERE id=$1", [id]);
    } catch (error) {
      if (error.code === '23505') throw fail(409, 'Another open report already covers this event.');
      throw error;
    }
  } else {
    if (report.status !== 'open') throw fail(409, 'This report was already reviewed.');
    await q('UPDATE event_reports SET status=$2, reviewed_at=now() WHERE id=$1', [id, action === 'dismiss' ? 'dismissed' : 'resolved']);
  }
  await q('INSERT INTO admin_audit_log(actor_id,action,target,detail) VALUES($1,$2,$3,$4)',
    [uid, 'event_report_' + action, id, JSON.stringify({ eventId: report.event_id, previousStatus: report.status })]);
  return { ok: true };
}
