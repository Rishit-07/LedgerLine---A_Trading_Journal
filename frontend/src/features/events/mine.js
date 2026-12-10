/* My events: what you are going to and what you run. */
import { h, dayKey, dayLabel } from './ui.js';
import { eventRow, empty, aLink, eventIconLink } from './parts.js';
import { createCoverLoader } from './cover-image.js';
import { swap, revealList, slidePill } from './motion.js';

export function buildMine(root, { data, request, signal }) {
  const covers = createCoverLoader(request, signal);
  const all = data.events ?? [];
  let tab = 'upcoming', role = 'all', q = '';
  const list = h('div');
  const tabs = h('div', { class: 'ev-tabs', role: 'tablist', 'aria-label': 'My events' });
  const pill = h('span', { class: 'ev-pill', 'aria-hidden': 'true' });
  tabs.append(pill);
  const search = h('input', { type: 'search', placeholder: 'Search my events', 'aria-label': 'Search my events', maxlength: 60 });
  const chips = h('div', { class: 'ev-chips', role: 'group', 'aria-label': 'Filter by role' });

  function fill() {
    const rows = all.filter((e) => (tab === 'past' ? e.past : !e.past)
      && (role === 'all' || (role === 'hosting' ? Boolean(e.myRole) : !e.myRole))
      && (!q || e.title.toLowerCase().includes(q)));
    rows.sort((a, b) => (tab === 'past' ? new Date(b.startsAt) - new Date(a.startsAt) : new Date(a.startsAt) - new Date(b.startsAt)));
    list.replaceChildren();
    if (!rows.length) { list.append(q ? empty('No match', 'Try another word.') : tab === 'past' ? empty('No past events', 'Events you attended or ran show up here.') : empty('Nothing coming up', 'Find something to go to, or host your own.', h('div', { class: 'ev-actions' }, aLink('/events', 'Browse events', 'btn btn-primary'), aLink('/events/new', 'Create event')))); return; }
    let day = '', group;
    for (const e of rows) {
      const k = dayKey(e.startsAt);
      if (k !== day) { day = k; const l = dayLabel(e.startsAt); group = h('section', { class: 'ev-day' }, h('h2', {}, l.main, ' ', h('span', { text: l.sub })), h('div', { class: 'ev-list' })); list.append(group); }
      const row = eventRow(e, { coverLoader: covers, href: e.myRole ? `/e/${e.slug}/manage` : '/e/' + e.slug });
      const checkIn = e.canOpenCheckIn ? eventIconLink(`/e/${e.slug}/manage?tab=checkin`, 'scan', `Open check-in for ${e.title}`, { class: 'btn btn-secondary ev-ib ev-mine-checkin' }) : null;
      group.lastChild.append(checkIn ? h('div', { class: 'ev-mine-row' }, row, checkIn) : row);
    }
    revealList(list, '.ev-row', { y: 10, stagger: 0.03 });
  }
  for (const [key, label] of [['upcoming', 'Upcoming'], ['past', 'Past']]) {
    tabs.append(h('button', { type: 'button', role: 'tab', 'data-key': key, 'aria-selected': String(key === tab), onclick: (ev) => { if (tab === key) return; tab = key; for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.key === key)); slidePill(pill, ev.currentTarget); swap(list, fill); } }, label));
  }
  for (const [key, label] of [['all', 'All'], ['hosting', 'Hosting'], ['guest', 'Going']]) {
    chips.append(h('button', { type: 'button', class: 'ev-chip', 'aria-pressed': String(key === role), 'data-key': key, onclick: () => { role = key; for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.key === key)); swap(list, fill); } }, label));
  }
  search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); fill(); });
  root.replaceChildren(h('div', { class: 'ev-top ev-mine-top' }, h('div', {}, h('h1', { text: 'My events' }), h('p', { text: 'Tickets for events you are going to, and the ones you run.' })), h('div', { class: 'ev-actions' }, aLink('/events', 'Discover'), aLink('/events/new', 'Create event', 'btn btn-primary'))),
    h('div', { class: 'ev-mine-switcher' }, tabs), h('div', { class: 'ev-two' }, h('label', { class: 'ev-f' }, h('span', { text: 'Search' }), h('span', { class: 'n-in' }, search)), chips), list);
  fill();
  requestAnimationFrame(() => slidePill(pill, tabs.querySelector('[aria-selected=true]'), { first: true }));
  revealList(root, ':scope > .ev-top', { y: 12 });
}
