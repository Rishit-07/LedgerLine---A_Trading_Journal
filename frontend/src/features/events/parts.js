/* Pieces shared by the Events pages. */
import { h, icon, timeOf, coverStyle, initials } from './ui.js';
import { paintAvatarPhoto } from '../../pages/profile-picture.js';
import { timeState } from './calendar-core.js';

const TAGS = { going: ['Going', 'go'], checked_in: ['Checked in', 'go'], pending: ['Pending', 'wait'], waitlisted: ['Waitlist', 'wait'], offered: ['Seat offered', 'wait'], declined: ['Declined', 'stop'] };
const ROLES = { host: 'Hosting', co_host: 'Co-host', checkin: 'Check-in' };

export function myTag(e) {
  if (e.myRole) return h('span', { class: 'ev-tag go', text: ROLES[e.myRole] });
  const t = TAGS[e.myStatus];
  return t ? h('span', { class: 'ev-tag ' + t[1], text: t[0] }) : null;
}
/** "Live now" or "Starts in 2 h", only when it is true at the moment the list is drawn. */
export function stateTag(e) {
  if (e.status === 'cancelled') return h('span', { class: 'ev-tag stop', text: 'Cancelled' });
  if (e.past === true) return h('span', { class: 'ev-tag', text: 'Ended' });
  const s = timeState(e);
  return s ? h('span', { class: 'ev-tag ev-' + s.kind, text: s.text }) : null;
}
export const whereLine = (e) => (e.format === 'online' ? 'Online' : e.city ? `${e.city}${e.country ? ', ' + e.country : ''}` : 'In person');

/** Discover exposes a count, not the guest list. Only show the viewer's own identity. */
export function goingBadge(event, viewer) {
  const count = Number(event.going);
  if (!Number.isSafeInteger(count) || count < 1) return null;
  const own = Boolean(viewer && ['going', 'checked_in'].includes(event.myStatus));
  const avatar = h('span', { class: 'ev-av ev-going-avatar ev-going-mini', 'aria-hidden': 'true' },
    viewer?.name && own ? h('span', { text: initials(viewer.name) }) : icon('users', 14));
  if (own && viewer.photoUrl) {
    const photo = h('img', { alt: '', decoding: 'async', width: 24, height: 24 });
    avatar.append(photo);
    paintAvatarPhoto(photo, viewer.photoUrl);
  }
  const remaining = count - 1;
  const label = own
    ? (remaining ? `You +${remaining} ${remaining === 1 ? 'other' : 'others'} going` : 'You’re going')
    : `${count} going`;
  return h('span', { class: 'ev-going-badge' }, avatar, h('span', { text: label }));
}

/** Each event row is a link, so it opens its page in one action. */
export function eventRow(e, { coverLoader, viewer, href = '/e/' + e.slug } = {}) {
  const thumb = h('span', { class: 'ev-thumb', style: coverStyle(e.cover), 'aria-hidden': 'true' });
  coverLoader?.(thumb, e);
  const inner = [
    h('span', { class: 'ev-row-copy' },
      h('time', { datetime: e.startsAt, text: timeOf(e.startsAt) }),
      h('b', { text: e.title }),
      h('small', { class: 'ev-row-location' }, icon(e.format === 'online' ? 'video' : 'pin', 14), h('span', { text: whereLine(e) })),
      e.venue && e.format === 'in_person' ? h('small', { text: e.venue }) : null,
      h('span', { class: 'ev-row-social' }, stateTag(e), myTag(e), goingBadge(e, viewer))),
    thumb,
  ];
  return h('a', { class: 'ev-row', href }, ...inner);
}

export function skeleton(n = 4) { return h('div', { 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => h('div', { class: 'ev-skel', style: 'margin-bottom:8px' }))); }

export const empty = (title, text, action) => h('div', { class: 'ev-empty' }, h('strong', { text: title }), h('span', { text }), action);

export const go = (path) => location.assign(path);
export const aLink = (href, text, cls = 'btn btn-secondary', name) => h('a', { class: cls, href, 'data-no-icon': name ? '' : null }, name ? icon(name, 16) : null, text);

// Secondary navigation stays compact while keeping its full accessible name.
export const eventIconLink = (href, name, label, attrs = {}) => h('a', {
  class: 'btn btn-secondary ev-ib', href, 'aria-label': label, title: label, 'data-no-icon': '', ...attrs,
}, icon(name, 18));
