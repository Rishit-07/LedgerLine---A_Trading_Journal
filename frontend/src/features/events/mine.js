/* My events: what you are going to and what you run. */
import { h, icon, iconButton, dayKey, dayLabel } from './ui.js';
import { monthGrid, shiftMonth, keyOf } from './calendar-core.js';
import { eventRow, empty, aLink, eventIconLink } from './parts.js';
import { createCoverLoader } from './cover-image.js';
import { swap, revealList, slidePill } from './motion.js';

export function buildMine(root, { data, request, signal }) {
  const covers = createCoverLoader(request, signal);
  const all = data.events ?? [];
  const saved = data.saved ?? [];
  let tab = new URLSearchParams(location.search).get('tab') === 'saved' ? 'saved' : 'upcoming', role = 'all', q = '';
  const list = h('div');
  const tabs = h('div', { class: 'ev-tabs', role: 'tablist', 'aria-label': 'My events' });
  const pill = h('span', { class: 'ev-pill', 'aria-hidden': 'true' });
  tabs.append(pill);
  const search = h('input', { type: 'search', placeholder: 'Search my events', 'aria-label': 'Search my events', maxlength: 60 });
  const chips = h('div', { class: 'ev-chips', role: 'group', 'aria-label': 'Filter by role' });

  const matches = (e) => !q || e.title.toLowerCase().includes(q);
  const matchesRole = (e) => role === 'all' || (role === 'hosting' ? Boolean(e.myRole) : !e.myRole && e.myStatus !== 'declined');
  const savedIsClosed = (e) => e.past || e.status === 'cancelled';
  function fill() {
    chips.hidden = tab === 'saved';
    viewSwitch.hidden = tab === 'saved';
    const rows = tab === 'saved' ? saved.filter(matches) : all.filter((e) => (tab === 'past' ? e.past : !e.past) && matchesRole(e) && matches(e));
    if (tab === 'saved') rows.sort((a, b) => Number(savedIsClosed(a)) - Number(savedIsClosed(b)) ||
      (savedIsClosed(a) ? Date.parse(b.startsAt) - Date.parse(a.startsAt) : Date.parse(a.startsAt) - Date.parse(b.startsAt)));
    else rows.sort((a, b) => (tab === 'past' ? Date.parse(b.startsAt) - Date.parse(a.startsAt) : Date.parse(a.startsAt) - Date.parse(b.startsAt)));
    list.replaceChildren();
    if (!rows.length) {
      list.append(q ? empty('No match', 'Try another word.')
        : tab === 'saved' ? empty('No saved events yet', 'Tap the bookmark icon on any event to find it here.', aLink('/events', 'Browse events', 'btn btn-primary', 'compass'))
          : tab === 'past' ? empty('No past events', 'Events you attended or ran show up here.')
            : empty('Nothing coming up', 'Find something to go to, or host your own.', h('div', { class: 'ev-actions' }, aLink('/events', 'Browse events', 'btn btn-primary', 'compass'), aLink('/events/new', 'Create event', undefined, 'plus'))));
      return;
    }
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
  // Month view: one cell per day, a dot per event, and the chosen day's events listed underneath.
  let mode = 'list', cursor = (() => { const d = new Date(); return { year: d.getFullYear(), month: d.getMonth() }; })(), picked = null;
  const firstDay = (() => { try { return new Intl.Locale(navigator.language).weekInfo?.firstDay ?? 1; } catch { return 1; } })();
  const calendar = h('div', { class: 'ev-cal', hidden: true });
  const filtered = () => all.filter((e) => matchesRole(e) && matches(e));
  function paintCalendar(animate) {
    const byDay = new Map();
    for (const e of filtered()) { const k = dayKey(e.startsAt); (byDay.get(k) ?? byDay.set(k, []).get(k)).push(e); }
    const title = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(new Date(cursor.year, cursor.month, 1));
    const go = (by) => () => { cursor = shiftMonth(cursor, by); picked = null; paintCalendar(true); };
    const today = (() => { const d = new Date(); return keyOf(d.getFullYear(), d.getMonth(), d.getDate()); })();
    const names = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, firstDay === 7 ? 7 + i : firstDay + i))));
    const grid = h('div', { class: 'ev-cal-grid', role: 'grid', 'aria-label': title },
      h('div', { class: 'ev-cal-week', role: 'row' }, ...names.map((n) => h('span', { role: 'columnheader', text: n }))),
      ...monthGrid(cursor.year, cursor.month, firstDay).map((week) => h('div', { class: 'ev-cal-week', role: 'row' }, ...week.map((d) => {
        const rows = byDay.get(d.key) ?? [];
        const cell = h('button', { type: 'button', role: 'gridcell', class: 'ev-cal-day', 'data-out': String(!d.inMonth), 'aria-current': d.key === today ? 'date' : null, 'aria-pressed': String(picked === d.key),
          'aria-label': `${d.key}${rows.length ? `, ${rows.length} ${rows.length === 1 ? 'event' : 'events'}` : ''}`,
          onclick: () => { picked = picked === d.key ? null : d.key; paintCalendar(false); } },
          h('span', { text: String(d.day) }), rows.length ? h('i', { 'aria-hidden': 'true', text: rows.length > 1 ? String(rows.length) : '' }) : null);
        return cell;
      }))));
    const chosen = picked ? byDay.get(picked) ?? [] : [...byDay].filter(([k]) => k.startsWith(`${cursor.year}-${String(cursor.month + 1).padStart(2, '0')}`)).sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([, v]) => v);
    const side = h('div', { class: 'ev-cal-list' }, h('h2', { text: picked ? dayLabel(picked + 'T12:00:00').main + ' ' + dayLabel(picked + 'T12:00:00').sub : 'This month' }),
      ...(chosen.length ? chosen.map((e) => eventRow(e, { coverLoader: covers, href: e.myRole ? `/e/${e.slug}/manage` : '/e/' + e.slug })) : [empty(picked ? 'Nothing on this day' : 'Nothing this month', 'Pick another day or month.')]));
    calendar.replaceChildren(h('div', { class: 'ev-cal-head' }, iconButton('back', 'Previous month', go(-1)), h('h2', { text: title, 'aria-live': 'polite' }), iconButton('forward', 'Next month', go(1))), h('div', { class: 'ev-cal-body' }, grid, side));
    if (animate) revealList(calendar, '.ev-cal-day', { y: 6, stagger: 0.008 });
  }
  const calendarButton = h('button', { type: 'button', 'aria-pressed': 'false', 'data-mode': 'calendar', onclick: () => setMode('calendar') }, icon('cal', 15), 'Calendar');
  const viewSwitch = h('div', { class: 'ev-discover-view', role: 'group', 'aria-label': 'Layout' },
    h('button', { type: 'button', 'aria-pressed': 'true', 'data-mode': 'list', onclick: () => setMode('list') }, icon('timeline', 15), 'List'),
    calendarButton);
  function setMode(next) {
    if (mode === next) return;
    mode = next;
    for (const b of viewSwitch.children) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    list.hidden = mode === 'calendar'; calendar.hidden = mode === 'list'; tabs.parentElement.hidden = mode === 'calendar';
    if (mode === 'calendar') paintCalendar(true);
  }
  const refresh = () => (mode === 'calendar' ? paintCalendar(false) : fill());
  for (const [key, label] of [['upcoming', 'Upcoming'], ['past', 'Past'], ['saved', 'Saved']]) {
    tabs.append(h('button', { type: 'button', role: 'tab', 'data-key': key, 'aria-selected': String(key === tab), onclick: (ev) => { if (tab === key) return; tab = key; for (const b of tabs.querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.key === key)); slidePill(pill, ev.currentTarget); swap(list, fill); } }, icon(({ upcoming: 'cal', past: 'clock', saved: 'bookmark' })[key], 15), label));
  }
  for (const [key, label] of [['all', 'All'], ['hosting', 'Hosting'], ['guest', 'Going']]) {
    chips.append(h('button', { type: 'button', class: 'ev-chip', 'aria-pressed': String(key === role), 'data-key': key, onclick: () => { role = key; for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.key === key)); mode === 'calendar' ? paintCalendar(false) : swap(list, fill); } }, icon(({ all: 'list', hosting: 'users', guest: 'check' })[key], 15), label));
  }
  search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); refresh(); });
  const hs = data.hostStats;
  const stat = (n, label) => h('div', { class: 'ev-kpi' }, h('strong', { text: String(n) }), h('span', { text: label }));
  const hostStrip = hs ? h('div', { class: 'ev-kpis ev-host-strip', 'aria-label': 'Your hosting so far' }, stat(hs.events, 'Events hosted'), stat(hs.guests, 'Guests going'),
    stat(hs.showRate == null ? 'n/a' : Math.round(hs.showRate * 100) + '%', 'Showed up'), stat(hs.returning, 'Came to more than one')) : null;
  root.replaceChildren(h('div', { class: 'ev-top ev-mine-top' }, h('div', {}, h('h1', { text: 'My events' }), h('p', { text: 'Find your tickets, hosted events, and bookmarks.' })), h('div', { class: 'ev-actions' }, aLink('/events', 'Discover', undefined, 'compass'), aLink('/events/new', 'Create event', 'btn btn-primary', 'plus'))),
    hostStrip,
    h('div', { class: 'ev-mine-bar' }, h('div', { class: 'ev-mine-switcher' }, tabs), viewSwitch), h('div', { class: 'ev-two' }, h('label', { class: 'ev-f' }, h('span', { text: 'Search' }), h('span', { class: 'n-in' }, search)), chips), list, calendar);
  fill();
  requestAnimationFrame(() => slidePill(pill, tabs.querySelector('[aria-selected=true]'), { first: true }));
  revealList(root, ':scope > .ev-top', { y: 12 });
}
