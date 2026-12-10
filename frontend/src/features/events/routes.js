/* Event URLs: /events, /events/new, /events/mine, /e/<slug>, /e/<slug>/manage and /e/<slug>/t/<ticket> (the address inside a ticket QR). */
const eventPath = /^\/e\/([a-z0-9][a-z0-9-]{2,79})(?:\/(manage)|\/t\/([A-Za-z0-9_-]{22}))?$/;
const fixed = { '/events': 'events', '/events/new': 'events/new', '/events/mine': 'events/mine' };
export function eventPageKey(path) {
  if (Object.hasOwn(fixed, path)) return fixed[path];
  const m = eventPath.exec(path ?? '');
  return m ? (m[2] ? 'events/manage' : m[3] ? 'events/ticket' : 'events/view') : null;
}
export const eventRoute = (path) => {
  const m = eventPath.exec(path ?? '');
  return m ? { slug: m[1], token: m[3] ?? null } : { slug: null, token: null };
};
