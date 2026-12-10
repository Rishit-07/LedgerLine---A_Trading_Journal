/* Pieces shared by the Events pages. */
import { h, timeOf, coverStyle } from './ui.js';

const TAGS = { going: ['Going', 'go'], checked_in: ['Checked in', 'go'], pending: ['Pending', 'wait'], waitlisted: ['Waitlist', 'wait'], offered: ['Seat offered', 'wait'], declined: ['Declined', 'stop'] };
const ROLES = { host: 'Hosting', co_host: 'Co-host', checkin: 'Check-in' };

export function myTag(e) {
  if (e.myRole) return h('span', { class: 'ev-tag go', text: ROLES[e.myRole] });
  const t = TAGS[e.myStatus];
  return t ? h('span', { class: 'ev-tag ' + t[1], text: t[0] }) : null;
}
export const whereLine = (e) => (e.format === 'online' ? 'Online' : e.city ? `${e.city}${e.country ? ', ' + e.country : ''}` : 'In person');

/** One row of a list. A link by default, or a button when `onPick` is given. */
export function eventRow(e, { onPick, href = '/e/' + e.slug } = {}) {
  const inner = [
    h('time', { datetime: e.startsAt, text: timeOf(e.startsAt) }),
    h('span', { class: 'ev-thumb', style: coverStyle(e.cover), 'aria-hidden': 'true' }),
    h('span', {}, h('b', { text: e.title }), h('small', { text: whereLine(e) + (e.going ? ` · ${e.going} going` : '') })),
    myTag(e) ?? h('span'),
  ];
  if (onPick) return h('button', { type: 'button', class: 'ev-row', 'data-slug': e.slug, onclick: () => onPick(e.slug) }, ...inner);
  return h('a', { class: 'ev-row', href }, ...inner);
}

export function skeleton(n = 4) { return h('div', { 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => h('div', { class: 'ev-skel', style: 'margin-bottom:8px' }))); }

export const empty = (title, text, action) => h('div', { class: 'ev-empty' }, h('strong', { text: title }), h('span', { text }), action);

export const go = (path) => location.assign(path);
export const aLink = (href, text, cls = 'btn btn-secondary') => h('a', { class: cls, href, text });
