/* Discover: a night globe with city pins, the list beside it, online events in a tray. */
import { h, icon, dayKey, dayLabel, timeOf, coverStyle } from './ui.js';
import { eventRow, empty, aLink, eventIconLink, whereLine, myTag } from './parts.js';
import { venueMap } from './venue.js';
import { createCoverLoader } from './cover-image.js';
import { mountGlobe } from './globe.js';
import { revealList, swap, arrive, gsap, calm } from './motion.js';

const CHIPS = [['all', 'All'], ['in_person', 'In person'], ['online', 'Online'], ['week', 'This week'], ['going', 'Going']];
const inWeek = (e) => new Date(e.startsAt) < new Date(Date.now() + 7 * 864e5);
const FILTERS = {
  all: () => true, in_person: (e) => e.format === 'in_person', online: (e) => e.format === 'online', week: inWeek,
  going: (e) => ['going', 'checked_in', 'pending', 'waitlisted', 'offered'].includes(e.myStatus) || e.myRole,
};

export function buildDiscover(root, { data, request, signal }) {
  const events = data.events ?? [];
  const covers = createCoverLoader(request, signal);
  const locationCard = h('div', { class: 'ev-discover-venue', id: 'ev-discover-venue' });
  let filter = 'all', selected = null, city = null;
  const cityBox = h('section', { 'aria-label': 'Explore local events' });
  const cityGrid = h('div', { class: 'ev-city-list' });
  const cityReset = h('button', { class: 'ev-text-action', type: 'button', hidden: true, onclick: () => { city = null; paint(false); cityGrid.firstChild?.focus(); } }, 'All cities');
  cityBox.append(h('div', { class: 'ev-discover-heading' }, h('h2', { text: 'Explore local events' }), cityReset), cityGrid);
  const cityKey = (e) => `${e.city} · ${e.country ?? ''}`;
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

  function pick(slug, fromList = false) {
    selected = events.find((e) => e.slug === slug) ?? null;
    for (const b of list.querySelectorAll('button.ev-row')) {
      const active = b.dataset.slug === slug;
      b.setAttribute('aria-current', String(active));
      b.setAttribute('aria-expanded', String(active));
      if (active) b.setAttribute('aria-controls', 'ev-discover-venue');
      else b.removeAttribute('aria-controls');
    }
    globe.select(slug);
    paintSel();
    if (!fromList && locationCard.isConnected && locationCard.getBoundingClientRect().top > window.innerHeight) {
      locationCard.scrollIntoView({ block: 'nearest', behavior: calm() ? 'instant' : 'smooth' });
    }
  }
  function paintSel() {
    locationCard.remove();
    if (!selected) { sel.hidden = true; return; }
    const e = selected;
    const row = [...list.querySelectorAll('.ev-row')].find((el) => el.dataset.slug === e.slug);
    if (row) {
      locationCard.replaceChildren(venueMap(e) ?? h('small', { class: 'ev-note', text: whereLine(e) }),
        eventIconLink('/e/' + e.slug, 'forward', 'Event details'));
      row.after(locationCard);
    }
    sel.replaceChildren(
      h('span', { class: 'ev-mono', style: 'color:#b9c2e8', text: `${dayLabel(e.startsAt).main} · ${timeOf(e.startsAt)} · ${whereLine(e)}` }),
      h('b', { text: e.title }),
      h('div', { class: 'ev-actions' }, myTag(e), eventIconLink('/e/' + e.slug, 'forward', 'Event details')),
    );
    sel.hidden = false;
    if (!calm()) gsap.fromTo(sel, { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: 'power3.out', clearProps: 'transform,opacity' });
  }

  function paint(animate) {
    const filtered = events.filter(FILTERS[filter]);
    const local = new Map();
    for (const e of filtered) {
      if (e.format !== 'in_person' || !e.city) continue;
      const key = cityKey(e);
      const entry = local.get(key) ?? { city: e.city, country: e.country, count: 0 };
      entry.count++;
      local.set(key, entry);
    }
    if (!local.has(city)) city = null;
    const shown = city ? filtered.filter((e) => e.format === 'in_person' && cityKey(e) === city) : filtered;
    cityBox.hidden = local.size < 2;
    cityReset.hidden = city === null;
    cityGrid.replaceChildren(...[...local].sort((a,b) => b[1].count - a[1].count || a[0].localeCompare(b[0])).map(([key, item]) =>
      h('button', { type: 'button', class: 'ev-surface', 'aria-pressed': String(city === key), 'data-city': key, onclick: () => {
        city = city === key ? null : key; paint(false);
        [...cityGrid.children].find((button) => button.dataset.city === key)?.focus({ preventScroll: true });
      } }, h('span', { class: 'ev-av' }, icon('pin', 15)), h('span', {}, h('strong', { text: item.city }),
        h('small', { text: `${item.country ? item.country + ' · ' : ''}${item.count} ${item.count === 1 ? 'event' : 'events'}` })))));
    const pinned = shown.filter((e) => e.pin);
    const online = city ? [] : shown.filter((e) => e.format === 'online');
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
          group = h('section', { class: 'ev-day' }, h('h2', {}, l.main, ' ', h('span', { text: l.sub })), h('div', { class: 'ev-list' }));
          list.append(group);
        }
        group.lastChild.append(eventRow(e, { onPick: e.pin ? (slug) => pick(slug, true) : null, coverLoader: covers }));
      }
      trayRow.replaceChildren(...online.map((e) => {
        const thumb = h('span', { class: 'ev-thumb', style: coverStyle(e.cover), 'aria-hidden': 'true' });
        covers(thumb, e);
        return h('a', { class: 'ev-mini', href: '/e/' + e.slug }, thumb, h('span', {}, h('b', { text: e.title }), h('small', { text: `${dayLabel(e.startsAt).main} · ${timeOf(e.startsAt)}` })));
      }));
      tray.hidden = !online.length;
      foot.replaceChildren(h('span', { text: `${pinned.length} in person ${pinned.length === 1 ? 'city pin' : 'city pins'}` }), h('span', { text: 'Drag to turn the globe' }));
      globe.setPins(pinned);
      if (selected && !shown.includes(selected)) { selected = null; paintSel(); }
      else if (selected) pick(selected.slug, true);
      if (animate) revealList(list, '.ev-row', { y: 12, stagger: 0.035 });
    };
    if (animate) swap(list, fill); else fill();
  }

  for (const [key, label] of CHIPS) {
    chips.append(h('button', { type: 'button', class: 'ev-chip', 'aria-pressed': String(key === filter), 'data-key': key, onclick: (ev) => {
      if (filter === key) return;
      filter = key; city = null;
      for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.key === key));
      paint(true);
    } }, label));
  }

  const top = h('div', { class: 'ev-top' }, h('div', {}, h('h1', { text: 'Discover events' }), h('p', { text: 'Meetups and sessions from traders and clubs. Pick a city, or join online.' })),
    h('div', { class: 'ev-actions' }, eventIconLink('/events/mine', 'cal', 'My events'), aLink('/events/new', 'Create event', 'btn btn-primary')));
  root.replaceChildren(top, chips, h('div', { class: 'ev-split ev-discovery' }, h('div', { class: 'ev-main' }, h('div', { class: 'ev-discover-heading' }, h('h2', { text: 'Upcoming events' })), list, tray), h('div', { class: 'ev-side' }, cityBox, globeRoot)));
  paint(false);
  revealList(root, ':scope > .ev-top, :scope > .ev-chips', { y: 14, stagger: 0.08 });
  arrive(globeRoot, { y: 28, delay: 0.1 });
  revealList(list, '.ev-day', { y: 16, delay: 0.2, stagger: 0.08 });
  return () => globe.destroy();
}
