// An eligible RSVP lets a guest privately contact the primary host. It does
// not connect fellow guests to one another or grant group invitations.
export const CONTACT_STATUSES = ['pending', 'waitlisted', 'offered', 'going', 'checked_in'];
export const canContactHost = (status) => CONTACT_STATUSES.includes(status);
const eligible = `r.status IN (${CONTACT_STATUSES.map(status => "'" + status + "'").join(',')})`;

export function eventHostConnection(a, b) {
  return `EXISTS (
    SELECT 1 FROM event_registrations r JOIN events e ON e.id=r.event_id
    WHERE ${eligible} AND ((r.user_id=${a} AND e.host_user_id=${b})
      OR (r.user_id=${b} AND e.host_user_id=${a}))
  )`;
}

export async function contactHostForEvent(db, uid, slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{1,160}$/.test(slug)) return null;
  const { rows } = await db.query(`SELECT e.host_user_id AS uid
    FROM events e JOIN event_registrations r ON r.event_id=e.id
    WHERE e.slug=$2 AND r.user_id=$1 AND e.host_user_id<>$1 AND ${eligible}`, [uid, slug]);
  return rows[0]?.uid ?? null;
}
