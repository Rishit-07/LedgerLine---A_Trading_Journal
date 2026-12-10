/* Discover: fixed search controls, a bounded timeline, and the city-level globe. */
import { h, icon, iconButton, dayKey, dayLabel, timeOf } from './ui.js';
import { eventRow, empty, aLink, eventIconLink, whereLine, myTag } from './parts.js';
import { venueMap } from './venue.js';
import { createCoverLoader } from './cover-image.js';
import { mountGlobe } from './globe.js';
import { discoverLocations, discoverResults } from './discover-filters.js';
import { discoverVoice } from './discover-voice.js';

const pageSize = 12;

export function buildDiscover(root, { data, request, signal }) {
  const events = data.events ?? [];
  const covers = createCoverLoader(request, signal);
  const locationCard = h('div', { class: 'ev-discover-venue', id: 'ev-discover-venue' });
  const isNarrow = window.matchMedia('(max-width: 899px)');
  let view = 'timeline', page = 0, selected = null, pinned = [], globe;
  const list = h('div', { class: 'ev-days' });
  const scroller = h('div', { class: 'ev-discover-scroll', role: 'region', tabindex: 0, 'aria-label': 'Upcoming events list' }, list);
  const count = h('p', { class: 'ev-note', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const prev = iconButton('back', 'Previous events', () => { page--; paint(true); });
  const next = iconButton('forward', 'Next events', () => { page++; paint(true); });
  const pager = h('div', { class: 'ev-actions ev-discover-pager' }, prev, next);
  const timeline = h('section', { class: 'ev-main ev-discover-timeline', id: 'ev-timeline' },
    h('div', { class: 'ev-discover-heading' }, h('h2', { text: 'Upcoming events' }), count, pager), scroller);
  const globeRoot = h('div', { class: 'ev-globe' });
  const sel = h('div', { class: 'ev-sel', hidden: true });
  const foot = h('p', { class: 'ev-globe-foot' });
  const globeSide = h('section', { class: 'ev-side ev-discover-globe', id: 'ev-globe-view', 'aria-label': 'Globe view' }, globeRoot);
  const layout = h('div', { class: 'ev-discover-layout', 'data-view': view }, timeline, globeSide);
  const wideView = () => !isNarrow.matches || view === 'globe';

  function syncGlobe() {
    if (!wideView()) {
      if (globe) { globe.destroy(); globe = null; globeRoot.replaceChildren(); }
      return;
    }
    if (!globe) {
      globe = mountGlobe(globeRoot, { onSelect: (slug) => pick(slug, true) });
      globeRoot.append(sel, foot);
    }
    globe.setPins(pinned);
    if (selected) globe.select(selected.slug);
  }

  function paintSelection() {
    locationCard.remove();
    for (const b of list.querySelectorAll('button.ev-row')) {
      const active = b.dataset.slug === selected?.slug;
      b.setAttribute('aria-expanded', String(active)); b.setAttribute('aria-current', String(active));
      if (active) b.setAttribute('aria-controls', locationCard.id); else b.removeAttribute('aria-controls');
    }
    if (!selected) { sel.hidden = true; sel.replaceChildren(); return; }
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
  }
  function pick(slug, fromGlobe) {
    selected = pinned.find(e => e.slug === slug && (fromGlobe || selected?.slug !== slug)) ?? null;
    globe?.select(selected?.slug);
    paintSelection();
  }

  const query = h('input', { type: 'search', maxlength: 100, placeholder: 'Search events, cities or hosts', 'aria-label': 'Search events', autocomplete: 'off' });
  const status = h('p', { class: 'ev-note ev-voice-status', id: 'ev-voice-status', role: 'status' });
  const voice = discoverVoice(query, status, () => update(), { signal });
  const form = h('form', { class: 'ev-search-field n-in', role: 'search', onsubmit: (ev) => { ev.preventDefault(); update(); } }, icon('search', 19), query, voice.button);
  const format = h('select', { id: 'ev-filter-format', name: 'format' }, ...[['','All events'],['in_person','In person'],['online','Online']].map(([value,text]) => h('option',{value,text})));
  const city = h('select', { id: 'ev-filter-location', name: 'city' }, h('option', { value: '', text: 'Any location' }), ...discoverLocations(events).map(([value,text]) => h('option',{value,text})));
  const from = h('input', { type: 'date', id: 'ev-date-from', 'aria-describedby': 'ev-date-hint' });
  const through = h('input', { type: 'date', id: 'ev-date-through', 'aria-describedby': 'ev-date-hint' });
  const filterField = (name, field) => h('div', { class: 'ev-f' }, h('label', { for: field.id, text: name }), h('span', { class: 'n-in' }, field));
  const week = h('input', { type: 'checkbox' });
  const going = h('input', { type: 'checkbox' });
  const filterLabel = h('span', { class: 'ev-filter-count', 'aria-hidden': 'true', hidden: true });
  const filterTrigger = h('summary', { class: 'btn btn-secondary ev-ib', 'aria-label': 'Filter events', title: 'Filter events' }, icon('sliders', 18), filterLabel);
  const filters = h('details', { class: 'ev-filter-popover' }, filterTrigger, h('div', { class: 'ev-filter-panel ev-surface' },
    h('div', { class: 'ev-filter-heading' }, h('strong', { text: 'Filters' }), h('button', { type: 'button', class: 'ev-text-action', onclick: () => {
      format.value = city.value = from.value = through.value = ''; week.checked = going.checked = false; update();
    } }, 'Reset')),
    filterField('Event type', format), filterField('Location', city),
    h('fieldset', { class: 'ev-date-filters' }, h('legend', {}, icon('cal', 16), ' Dates'),
      filterField('From', from), filterField('Through', through),
      h('small', { id: 'ev-date-hint', class: 'ev-note', text: 'Pick From only for one day. Add Through for a range. Dates use your time zone.' })),
    h('label', { class: 'ev-check' }, week, 'Next 7 days'), h('label', { class: 'ev-check' }, going, 'My events'),
    h('button', { type: 'button', class: 'btn btn-primary', onclick: () => closeFilters(true) }, 'Done')));
  function closeFilters(focus) { filters.open = false; if (focus) filterTrigger.focus(); }
  const outside = (ev) => { if (filters.open && !filters.contains(ev.target)) closeFilters(false); };
  const escape = (ev) => { if (filters.open && ev.key === 'Escape') { ev.preventDefault(); closeFilters(true); } };

  const timelineButton = h('button', { type: 'button', 'aria-pressed': 'true', 'aria-controls': timeline.id, onclick: () => setView('timeline') }, icon('timeline', 15), 'Timeline');
  const globeButton = h('button', { type: 'button', 'aria-pressed': 'false', 'aria-controls': globeSide.id, onclick: () => setView('globe') }, icon('globe', 15), 'Globe');
  const toggle = h('div', { class: 'ev-discover-view', role: 'group', 'aria-label': 'Events view' }, timelineButton, globeButton);
  function setView(key) {
    if (view === key) return;
    layout.dataset.view = view = key;
    timelineButton.setAttribute('aria-pressed', String(key === 'timeline'));
    globeButton.setAttribute('aria-pressed', String(key === 'globe'));
    syncGlobe();
  }

  function update() {
    if (format.value === 'online') city.value = '';
    through.min = from.value;
    if (from.value && through.value && through.value < from.value) through.value = '';
    city.disabled = format.value === 'online' || city.options.length === 1;
    page = 0;
    paint(true);
  }
  query.addEventListener('input', update);
  [format, city, from, through, week, going].forEach(el => el.addEventListener('change', update));
  function paint(resetScroll) {
    const options = { query: query.value, format: format.value, location: city.value, week: week.checked, going: going.checked, from: from.value, through: through.value };
    const shown = discoverResults(events, options);
    pinned = shown.filter((e) => e.pin);
    if (selected && !shown.includes(selected)) selected = null;
    const maxPage = Math.max(0, Math.ceil(shown.length / pageSize) - 1);
    page = Math.max(0, Math.min(page, maxPage));
    const first = page * pageSize, last = Math.min(first + pageSize, shown.length);
    const active = [options.format, options.location, options.week, options.going, options.from || options.through].filter(Boolean).length;
    filterTrigger.setAttribute('aria-label', active ? `Filter events (${active} active)` : 'Filter events');
    filterLabel.hidden = !active; filterLabel.textContent = active;
    count.textContent = shown.length ? (maxPage ? `${first + 1}–${last} of ${shown.length}` : `${shown.length} ${shown.length === 1 ? 'event' : 'events'}`) : '0 events';
    pager.hidden = maxPage === 0; prev.disabled = page === 0; next.disabled = page === maxPage;
    list.replaceChildren();
    if (!shown.length) {
      const filtered = active || query.value.trim();
      list.append(empty(filtered ? 'No matching events' : 'No events here yet',
        filtered ? 'Try another search or filter.' : 'Be the first to host one.',
        filtered ? null : aLink('/events/new', 'Create event', 'btn btn-primary')));
    }
    let day = '', group;
    for (const e of shown.slice(first, last)) {
      const k = dayKey(e.startsAt);
      if (k !== day) {
        day = k; const label = dayLabel(e.startsAt);
        group = h('section', { class: 'ev-day' }, h('h3', {}, label.main, ' ', h('span', { text: label.sub })), h('div', { class: 'ev-list' }));
        list.append(group);
      }
      group.lastChild.append(eventRow(e, { onPick: e.pin ? (slug) => pick(slug, false) : null, coverLoader: covers }));
    }
    foot.replaceChildren(h('span', { text: pinned.length ? `${pinned.length} ${pinned.length === 1 ? 'event pin' : 'event pins'} · drag to turn` : 'No in-person pins match. Switch to Timeline to see online events.' }));
    if (resetScroll) scroller.scrollTop = 0;
    syncGlobe();
    paintSelection();
  }

  const top = h('div', { class: 'ev-top' }, h('div', {}, h('h1', { text: 'Discover events' }), h('p', { text: 'Find trader meetups, club sessions and online events.' })),
    h('div', { class: 'ev-actions' }, eventIconLink('/events/mine', 'cal', 'My events'), aLink('/events/new', 'Create event', 'btn btn-primary')));
  const outerScroll = root.closest('.dash-content') ?? window;
  const topButton = iconButton('up', 'Back to top', () => {
    scroller.scrollTo({ top: 0, behavior: 'instant' });
    outerScroll.scrollTo({ top: 0, behavior: 'instant' });
    topHeading.focus({ preventScroll: true });
    refreshTopButton();
  }, { hidden: true });
  const topHeading = top.querySelector('h1');
  topHeading.tabIndex = -1;
  function refreshTopButton() {
    topButton.hidden = Math.max(scroller.scrollTop, outerScroll === window ? window.scrollY : outerScroll.scrollTop) < 220;
  }
  const controls = h('div', { class: 'ev-discover-controls' },
    h('div', { class: 'ev-discover-tools' }, form, h('div', { class: 'ev-actions ev-discover-utility' }, filters, topButton)), status, toggle);
  root.replaceChildren(top, h('div', { class: 'ev-discover-shell' }, controls, layout));
  scroller.addEventListener('scroll', refreshTopButton, { passive: true });
  outerScroll.addEventListener('scroll', refreshTopButton, { passive: true });
  document.addEventListener('pointerdown', outside);
  document.addEventListener('keydown', escape);
  isNarrow.addEventListener('change', syncGlobe);
  update();
  return () => {
    voice.dispose(); globe?.destroy();
    isNarrow.removeEventListener('change', syncGlobe);
    scroller.removeEventListener('scroll', refreshTopButton);
    outerScroll.removeEventListener('scroll', refreshTopButton);
    document.removeEventListener('pointerdown', outside);
    document.removeEventListener('keydown', escape);
  };
}
