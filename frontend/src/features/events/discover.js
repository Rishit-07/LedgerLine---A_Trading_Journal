/* Discover: a night globe with city pins, the list beside it, online events in a tray. */
import { h, icon, dayKey, dayLabel, timeOf, coverStyle } from './ui.js';
import { eventRow, empty, aLink, whereLine, myTag } from './parts.js';
import { mountGlobe } from './globe.js';
import { revealList, swap, arrive, gsap, calm } from './motion.js';

const CHIPS = [['all', 'All'], ['in_person', 'In person'], ['online', 'Online'], ['week', 'This week'], ['going', 'Going']];
const inWeek = (e) => new Date(e.startsAt) < new Date(Date.now() + 7 * 864e5);
const FILTERS = {
  all: () => true, in_person: (e) => e.format === 'in_person', online: (e) => e.format === 'online', week: inWeek,
  going: (e) => ['going', 'checked_in', 'pending', 'waitlisted', 'offered'].includes(e.myStatus) || e.myRole,
};

export function buildDiscover(root, { data }) {
  const events = data.events ?? [];
  let filter = 'all', selected = null;
  const list = h('div', { class: 'ev-days' });
  const globeRoot = h('div', { class: 'ev-globe' });
  const sel = h('div', { class: 'ev-sel', hidden: true });
  const foot = h('div', { class: 'ev-globe-foot' });
  const tray = h('section', { class: 'ev-online', hidden: true }, h('h2', { text: 'Online' }));
  const trayRow = h('div', { class: 'ev-tray' });
  tray.append(trayRow);
  const chips = h('div', { class: 'ev-chips', role: 'group', 'aria-label': 'Filter events' });
  const globe = mountGlobe(globeRoot, { onSelect: (slug) => pick(slug) });
  globeRoot.append(sel, foot);

  function pick(slug) {
    selected = events.find((e) => e.slug === slug) ?? null;
    for (const b of list.querySelectorAll('.ev-row')) b.setAttribute('aria-current', String(b.dataset.slug === slug));
    globe.select(slug);
    paintSel();
  }
  function paintSel() {
    if (!selected) { sel.hidden = true; return; }
    const e = selected;
    sel.replaceChildren(
      h('span', { class: 'ev-mono', style: 'color:#b9c2e8', text: `${dayLabel(e.startsAt).main} · ${timeOf(e.startsAt)} · ${whereLine(e)}` }),
      h('b', { text: e.title }),
      h('div', { class: 'ev-actions' }, myTag(e), aLink('/e/' + e.slug, e.myStatus || e.myRole ? 'Open event' : 'See event and RSVP', 'btn btn-primary')),
    );
    sel.hidden = false;
    if (!calm()) gsap.fromTo(sel, { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' });
  }

  function paint(animate) {
    const shown = events.filter(FILTERS[filter]);
    const pinned = shown.filter((e) => e.pin);
    const online = shown.filter((e) => e.format === 'online');
    const fill = () => {
      list.replaceChildren();
      if (!shown.length) {
        list.append(empty(filter === 'going' ? 'Nothing you are going to yet' : 'No events here yet', filter === 'all' ? 'Be the first to host one.' : 'Try another filter.', filter === 'all' ? aLink('/events/new', 'Create event', 'btn btn-primary') : null));
      }
      let day = '';
      let group;
      for (const e of shown) {
        const k = dayKey(e.startsAt);
        if (k !== day) {
          day = k; const l = dayLabel(e.startsAt);
          group = h('section', { class: 'ev-day' }, h('h2', { text: `${l.main} · ${l.sub}` }), h('div', { class: 'ev-list' }));
          list.append(group);
        }
        group.lastChild.append(eventRow(e, { onPick: e.pin ? pick : null }));
      }
      trayRow.replaceChildren(...online.map((e) => h('a', { class: 'ev-mini', href: '/e/' + e.slug }, h('span', { class: 'ev-thumb', style: coverStyle(e.cover), 'aria-hidden': 'true' }), h('span', {}, h('b', { text: e.title }), h('small', { text: `${dayLabel(e.startsAt).main} · ${timeOf(e.startsAt)}` })))));
      tray.hidden = !online.length;
      foot.replaceChildren(h('span', { text: `${pinned.length} in person ${pinned.length === 1 ? 'city pin' : 'city pins'}` }), h('span', { text: 'Drag to turn the globe' }));
      globe.setPins(pinned);
      if (selected && !shown.includes(selected)) { selected = null; paintSel(); }
      if (animate) revealList(list, '.ev-row', { y: 12, stagger: 0.035 });
    };
    if (animate) swap(list, fill); else fill();
  }

  for (const [key, label] of CHIPS) {
    chips.append(h('button', { type: 'button', class: 'ev-chip', 'aria-pressed': String(key === filter), 'data-key': key, onclick: (ev) => {
      if (filter === key) return;
      filter = key;
      for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.key === key));
      paint(true);
    } }, label));
  }

  const top = h('div', { class: 'ev-top' }, h('div', {}, h('h1', { text: 'Events' }), h('p', { text: 'Meetups and sessions from traders and clubs. Pick a city, or join online.' })),
    h('div', { class: 'ev-actions' }, aLink('/events/mine', 'My events'), aLink('/events/new', 'Create event', 'btn btn-primary')));
  root.replaceChildren(top, chips, h('div', { class: 'ev-split' }, h('div', { class: 'ev-main' }, list, tray), h('div', { class: 'ev-side' }, globeRoot)));
  paint(false);
  revealList(root, ':scope > .ev-top, :scope > .ev-chips', { y: 14, stagger: 0.08 });
  arrive(globeRoot, { y: 28, delay: 0.1 });
  revealList(list, '.ev-day', { y: 16, delay: 0.2, stagger: 0.08 });
  return () => globe.destroy();
}
