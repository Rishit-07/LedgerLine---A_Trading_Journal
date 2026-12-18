/* Discover: fixed search controls, quick time filters, a bounded timeline, a full map and the city-level globe. */
import { h, icon, iconButton, dayKey, dayLabel } from './ui.js';
import { eventRow, empty, aLink, eventIconLink } from './parts.js';
import { createCoverLoader } from './cover-image.js';
import { mountGlobe } from './globe.js';
import { discoverLocations, discoverResults, groupDiscoverPins } from './discover-filters.js';
import { discoverVoice } from './discover-voice.js';
import { mapPoints, mapCards, chipRanges } from './discover-map-points.js';
import { buildMiniMap } from './discover-minimap.js';
import { buildGlance } from './discover-glance.js';
import { travelSlugs, withinMinutes } from './discover-travel.js';
import { subscribeButton } from './discover-subscribe.js';
import { toPoint } from './navigation-core.js';
import { travelLabel } from './discover-travel.js';

const pageSize = 12;

export function buildDiscover(root, { data, request, signal, viewer }) {
  const events = data.events ?? [];
  const covers = createCoverLoader(request, signal);
  const isNarrow = window.matchMedia('(max-width: 899px)');
  let view = 'timeline', page = 0, selectedCity = null, cities = new Map(), globe, mapCtl = null, mapLoading = false, routing = false, currentCards = [], travel = new Map(), maxMinutes = 0, liveTraffic = false, travelBusy = false;
  const configP = request('/api/events?config=1', 'GET').catch(() => ({}));
  const list = h('div', { class: 'ev-days' });
  const count = h('p', { class: 'ev-note', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const prev = iconButton('back', 'Previous events', () => { page--; paint(true); });
  const next = iconButton('forward', 'Next events', () => { page++; paint(true); });
  const pager = h('div', { class: 'ev-actions ev-discover-pager' }, prev, next);
  const timeline = h('section', { class: 'ev-main ev-discover-timeline', id: 'ev-timeline' },
    h('div', { class: 'ev-discover-heading' }, h('h2', { text: 'Upcoming events' }), count, pager), list);
  const globeRoot = h('div', { class: 'ev-globe' });
  const cityTitle = h('h2', { id: 'ev-city-timeline-title', tabindex: -1 });
  const cityCount = h('p', { class: 'ev-note' });
  const cityDays = h('div', { class: 'ev-days' });
  const cityTimeline = h('section', { class: 'ev-city-timeline', id: 'ev-city-timeline', 'aria-labelledby': cityTitle.id, hidden: true },
    h('div', { class: 'ev-discover-heading' }, cityTitle, cityCount), cityDays);
  const foot = h('p', { class: 'ev-globe-foot' });
  const globeSide = h('section', { class: 'ev-side ev-discover-globe', id: 'ev-globe-view', 'aria-label': 'Globe view' }, globeRoot, cityTimeline);
  const mapRoot = h('div', { class: 'ev-mapv' });
  const glance = buildGlance({
    onDay: (key) => { const on = from.value === key && through.value === key; from.value = through.value = on ? '' : key; week.checked = false; update(); },
    onCity: (key) => { city.value = city.value === key ? '' : key; update(); },
  });
  const mapSide = h('section', { class: 'ev-side ev-discover-map', id: 'ev-map-view', 'aria-label': 'Map view' }, mapRoot, glance.el);
  const mini = buildMiniMap(() => setView('map'));
  mini.el.hidden = true;
  timeline.prepend(mini.el);
  const layout = h('div', { class: 'ev-discover-layout', 'data-view': view, 'data-side': 'globe' }, timeline, globeSide, mapSide);
  const results = h('div', { class: 'ev-discover-results', role: 'region', tabindex: 0, 'aria-label': 'Event results' }, layout);
  /** Which panel is showing. On a phone it is the chosen view; on a laptop the list is always there and the side is the map or the globe. */
  const side = () => (isNarrow.matches ? view : 'map');
  const wideView = () => side() === 'globe';

  function syncGlobe() {
    if (!wideView()) {
      if (globe) { globe.destroy(); globe = null; globeRoot.replaceChildren(); }
      return;
    }
    if (!globe) {
      globe = mountGlobe(globeRoot, { onSelect: (slug) => pick(slug) });
      globeRoot.append(foot);
    }
    globe.setPins(cities.values());
    if (selectedCity) globe.select(selectedCity, { turn: false });
  }

  async function syncMap() {
    layout.dataset.side = side();
    if (side() !== 'map') return;
    if (mapCtl) { mapCtl.invalidate(); return; }
    if (mapLoading) return;
    mapLoading = true;
    mapRoot.replaceChildren(h('p', { class: 'ev-note ev-mapv-loading', role: 'status', text: 'Loading the map…' }));
    try {
      routing = Boolean((await configP)?.routing);
      const { mountDiscoverMap } = await import('./discover-map-view.js');
      const ctl = await mountDiscoverMap(mapRoot, { request, routing, signal, coverLoader: covers, viewer, travelOf: (slug) => travel.get(slug) });
      if (!ctl) return;
      mapCtl = ctl; ctl.setCards(currentCards);
    } catch {
      mapRoot.replaceChildren(empty('The map didn’t load', 'Check your connection and try again. The list still works.',
        h('button', { type: 'button', class: 'btn btn-secondary', 'data-no-icon': '', onclick: () => { mapLoading = false; syncMap(); } }, icon('back', 16), 'Try again')));
    } finally { mapLoading = false; }
  }

  function renderCity() {
    const selection = cities.get(selectedCity);
    cityTimeline.hidden = !selection;
    if (!selection) { cityDays.replaceChildren(); return; }
    const n = selection.events.length;
    cityTitle.textContent = 'Events in ' + [selection.city, selection.country].filter(Boolean).join(', ');
    cityCount.textContent = `${n} ${n === 1 ? 'event' : 'events'}`;
    paintDays(cityDays, selection.events);
  }
  function pick(key) {
    if (!cities.has(key)) return;
    selectedCity = key;
    globe?.select(key);
    renderCity();
    // Announce the result for keyboard users and reveal it without jumping to the full event page.
    cityTitle.focus({ preventScroll: true });
    cityTitle.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }
  function paintDays(target, rows) {
    target.replaceChildren();
    let day = '', group;
    for (const e of rows) {
      const k = dayKey(e.startsAt);
      if (k !== day) {
        day = k; const label = dayLabel(e.startsAt);
        group = h('section', { class: 'ev-day' }, h('h3', {}, label.main, ' ', h('span', { text: label.sub })), h('div', { class: 'ev-list' }));
        target.append(group);
      }
      group.lastChild.append(eventRow(e, { coverLoader: covers, viewer }));
    }
  }

  const query = h('input', { type: 'search', maxlength: 100, placeholder: 'Search events', 'aria-label': 'Search events', autocomplete: 'off' });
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
  const following = h('input', { type: 'checkbox' });
  const savedOnly = h('input', { type: 'checkbox' });
  const filterLabel = h('span', { class: 'ev-filter-count', 'aria-hidden': 'true', hidden: true });
  const filterTrigger = h('summary', { class: 'btn btn-secondary ev-ib', 'aria-label': 'Filter events', title: 'Filter events' }, icon('sliders', 18), filterLabel);
  const filters = h('details', { class: 'ev-filter-popover' }, filterTrigger, h('div', { class: 'ev-filter-panel ev-surface' },
    h('div', { class: 'ev-filter-heading' }, h('strong', { text: 'Filters' }), h('button', { type: 'button', class: 'ev-text-action', onclick: () => {
      format.value = city.value = from.value = through.value = ''; week.checked = going.checked = following.checked = savedOnly.checked = false; update();
    } }, icon('back', 16), 'Reset')),
    filterField('Event type', format), filterField('Location', city),
    h('fieldset', { class: 'ev-date-filters' }, h('legend', {}, icon('cal', 16), ' Dates'),
      filterField('From', from), filterField('Through', through),
      h('small', { id: 'ev-date-hint', class: 'ev-note', text: 'Pick From only for one day. Add Through for a range. Dates use your time zone.' })),
    h('label', { class: 'ev-check' }, week, 'Next 7 days'), h('label', { class: 'ev-check' }, going, 'My events'),
    h('label', { class: 'ev-check' }, following, 'From people I follow'), h('label', { class: 'ev-check' }, savedOnly, 'Saved'),
    h('button', { type: 'button', class: 'btn btn-primary', onclick: () => closeFilters(true) }, icon('check', 16), 'Done')));
  function fitFilters() {
    if (!filters.open) return;
    const anchor = filterTrigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const topEdge = viewport?.offsetTop ?? 0;
    // The phone navigation pill floats above the bottom of the viewport.
    const dock = root.closest('.dashboard-page')?.querySelector('.dash-sidebar');
    const dockTop = dock && window.matchMedia('(max-width: 760px)').matches ? dock.getBoundingClientRect().top : Infinity;
    const bottomEdge = Math.min(topEdge + (viewport?.height ?? window.innerHeight), dockTop || Infinity);
    const below = bottomEdge - anchor.bottom - 16;
    const above = anchor.top - topEdge - 16;
    const upward = below < 200 && above > below;
    const zoom = anchor.height / filterTrigger.offsetHeight || 1;
    filters.toggleAttribute('data-open-upward', upward);
    filters.style.setProperty('--ev-filter-room', Math.max(60, (upward ? above : below) / zoom) + 'px');
  }
  filters.addEventListener('toggle', fitFilters);
  window.addEventListener('resize', fitFilters);
  window.visualViewport?.addEventListener('resize', fitFilters);
  function closeFilters(focus) { filters.open = false; if (focus) filterTrigger.focus(); }
  const outside = (ev) => { if (filters.open && !filters.contains(ev.target)) closeFilters(false); };
  const escape = (ev) => { if (filters.open && ev.key === 'Escape') { ev.preventDefault(); closeFilters(true); } };

  const timelineButton = h('button', { type: 'button', class: 'ev-narrow-only', 'aria-pressed': 'true', 'aria-controls': timeline.id, onclick: () => setView('timeline') }, icon('timeline', 15), 'Timeline');
  const mapButton = h('button', { type: 'button', 'aria-pressed': 'false', 'aria-controls': mapSide.id, onclick: () => setView('map') }, icon('map', 15), 'Map');
  const globeButton = h('button', { type: 'button', 'aria-pressed': 'false', 'aria-controls': globeSide.id, onclick: () => setView('globe') }, icon('globe', 15), 'Globe');
  const toggle = h('div', { class: 'ev-discover-view ev-phone-only', role: 'group', 'aria-label': 'Events view' }, timelineButton, mapButton, globeButton);
  function syncView() {
    const now = side();
    layout.dataset.view = view;
    root.classList.toggle('ev-map-mode', isNarrow.matches && view === 'map');
    timelineButton.setAttribute('aria-pressed', String(isNarrow.matches && view === 'timeline'));
    mapButton.setAttribute('aria-pressed', String(now === 'map'));
    globeButton.setAttribute('aria-pressed', String(now === 'globe' && !(isNarrow.matches && view === 'timeline')));
    syncGlobe(); syncMap();
  }
  function setView(key) {
    if (view === key) return;
    view = key;
    syncView();
    results.scrollTop = 0;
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
  [format, city, from, through, week, going, following, savedOnly].forEach(el => el.addEventListener('change', update));
  function paint(resetScroll) {
    const options = { query: query.value, format: format.value, location: city.value, week: week.checked, going: going.checked, following: following.checked, saved: savedOnly.checked, from: from.value, through: through.value };
    const shown = withinMinutes(discoverResults(events, options), travel, maxMinutes);
    cities = groupDiscoverPins(shown);
    const points = mapPoints(shown);
    currentCards = mapCards(points);
    mini.update(points, currentCards.length, shown.filter((e) => e.format === 'online').length);
    mapCtl?.setCards(currentCards);
    syncChips();
    glance.update(discoverResults(events, { ...options, from: '', through: '', week: false }), discoverResults(events, { ...options, location: '' }), { day: from.value && from.value === through.value ? from.value : '', cityKeyOn: city.value });
    if (!cities.has(selectedCity)) selectedCity = null;
    const maxPage = Math.max(0, Math.ceil(shown.length / pageSize) - 1);
    page = Math.max(0, Math.min(page, maxPage));
    const first = page * pageSize, last = Math.min(first + pageSize, shown.length);
    const active = [options.format, options.location, options.week, options.going, options.following, options.saved, options.from || options.through, maxMinutes].filter(Boolean).length;
    resetAll.hidden = !active && !query.value.trim();
    filterTrigger.setAttribute('aria-label', active ? `Filter events (${active} active)` : 'Filter events');
    filterLabel.hidden = !active; filterLabel.textContent = active;
    count.textContent = shown.length ? (maxPage ? `${first + 1}–${last} of ${shown.length}` : `${shown.length} ${shown.length === 1 ? 'event' : 'events'}`) : '0 events';
    pager.hidden = maxPage === 0; prev.disabled = page === 0; next.disabled = page === maxPage;
    list.replaceChildren();
    if (!shown.length) {
      const filtered = active || query.value.trim();
      list.append(empty(filtered ? 'No matching events' : 'No events here yet',
        filtered ? 'Try another search or filter.' : 'Be the first to host one.',
        filtered ? null : aLink('/events/new', 'Create event', 'btn btn-primary', 'plus')));
    }
    travelNote.textContent = maxMinutes ? `Showing events with an exact venue within ${maxMinutes === 60 ? '1 hour' : maxMinutes + ' minutes'} by car. Online and city-only events are hidden by this filter.` : '';
    if (shown.length) paintDays(list, shown.slice(first, last));
    decorateTravel();
    const n = cities.size;
    const mine = [...cities.values()].filter(c => c.mine).length;
    foot.replaceChildren(h('span', { text: n ? `${n} ${n === 1 ? 'city pin' : 'city pins'} · tap a pin to see its timeline` : 'No cities match. Switch to Timeline to see online events.' }),
      mine ? h('span', { class: 'ev-globe-key' }, h('i', { 'aria-hidden': 'true' }), mine > 1 ? 'Your event cities and connections' : 'Your event city') : null);
    if (resetScroll) results.scrollTop = 0;
    syncGlobe();
    renderCity();
  }

  const savedUrl = '/events/mine?tab=saved';
  const top = h('div', { class: 'ev-top' }, h('div', {}, h('h1', { text: 'Discover events' }), h('p', { text: 'Find trader meetups, club sessions and online events.' })),
    h('div', { class: 'ev-actions' }, eventIconLink('/events/mine', 'cal', 'My events'), aLink(savedUrl, 'Saved', 'btn btn-secondary ev-discover-saved', 'bookmark'), aLink('/events/new', 'Create event', 'btn btn-primary', 'plus')));
  const topButton = iconButton('up', 'Back to top', () => {
    results.scrollTo({ top: 0, behavior: 'instant' });
    topHeading.focus({ preventScroll: true });
    refreshTopButton();
  }, { hidden: true });
  const topHeading = top.querySelector('h1');
  topHeading.tabIndex = -1;
  function refreshTopButton() {
    topButton.hidden = results.scrollTop < 220;
  }
  /* Quick time filters. They set the same fields as the Filters panel, so the two always agree. */
  const isOn = (key) => {
    const r = chipRanges();
    if (key === 'online') return format.value === 'online';
    if (key === 'week') return week.checked && !from.value && !through.value;
    return from.value === r[key].from && through.value === r[key].through;
  };
  function toggleChip(key) {
    const r = chipRanges(), on = isOn(key);
    if (key === 'online') format.value = on ? '' : 'online';
    else if (key === 'week') { week.checked = !on; if (!on) from.value = through.value = ''; }
    else if (on) from.value = through.value = '';
    else { from.value = r[key].from; through.value = r[key].through; week.checked = false; }
    update();
  }
  const chipDefs = [['today', 'clock', 'Today'], ['weekend', 'cal', 'This weekend'], ['week', 'timeline', 'Next 7 days'], ['online', 'video', 'Online']];
  const chipButtons = chipDefs.map(([key, ic, label]) => h('button', { type: 'button', class: 'ev-chip', 'aria-pressed': 'false', 'data-no-icon': '', onclick: () => toggleChip(key) }, icon(ic, 16), label));
  const resetAll = h('button', { type: 'button', class: 'ev-chip ev-chip-reset', hidden: true, 'data-no-icon': '', onclick: () => {
    maxMinutes = 0; query.value = ''; format.value = city.value = from.value = through.value = ''; week.checked = going.checked = following.checked = savedOnly.checked = false; update();
  } }, icon('x', 16), 'Clear all');
  /* Travel times: asked for only when tapped, so nobody gets a location prompt just for opening the page. */
  const travelNote = h('p', { class: 'ev-note ev-travel-note', role: 'status' });
  const travelBtn = h('button', { type: 'button', class: 'ev-chip', hidden: true, 'aria-pressed': 'false', 'data-no-icon': '', onclick: toggleTravel }, icon('car', 16), 'Travel times');
  const within = [30, 60].map((m) => h('button', { type: 'button', class: 'ev-chip', hidden: true, 'aria-pressed': 'false', 'data-no-icon': '', onclick: () => { maxMinutes = maxMinutes === m ? 0 : m; page = 0; paint(true); } }, icon('clock', 16), m === 60 ? 'Within 1 h' : `Within ${m} min`));
  configP.then((c) => { liveTraffic = Boolean(c?.liveTraffic); travelBtn.hidden = !liveTraffic; });
  function syncTravel() {
    travelBtn.setAttribute('aria-pressed', String(travel.size > 0)); travelBtn.disabled = travelBusy;
    within.forEach((b, i) => { b.hidden = !travel.size; b.setAttribute('aria-pressed', String(maxMinutes === [30, 60][i])); });
  }
  function decorateTravel() {
    list.querySelectorAll('a.ev-row').forEach((a) => {
      a.querySelector('.ev-travel')?.remove();
      const t = travel.get(decodeURIComponent(a.getAttribute('href').slice(3)));
      if (t) a.querySelector('.ev-row-copy')?.append(h('small', { class: 'ev-travel' }, icon('car', 13), travelLabel(t)));
    });
    syncTravel();
  }
  async function toggleTravel() {
    if (travel.size) { travel = new Map(); maxMinutes = 0; paint(false); return; }
    travelBusy = true; syncTravel(); travelNote.textContent = 'Finding your location…';
    try {
      const pos = await new Promise((resolve, reject) => navigator.geolocation
        ? navigator.geolocation.getCurrentPosition((p) => resolve([p.coords.latitude, p.coords.longitude]), reject, { timeout: 10_000, maximumAge: 120_000 }) : reject(new Error('no location')));
      const slugs = travelSlugs(events);
      if (!slugs.length) { travelNote.textContent = 'No upcoming in-person events with an exact venue to time.'; return; }
      travelNote.textContent = 'Working out travel times…';
      const out = await request('/api/events', 'POST', { action: 'times', from: toPoint(pos), slugs, mode: 'drive' });
      travel = new Map((out?.times ?? []).map((t) => [t.slug, t]));
      travelNote.textContent = travel.size ? 'Times are by car with traffic right now. Tap Within to filter.' : 'None of these venues are close enough to time (200 km limit).';
      paint(false);
    } catch (error) {
      travelNote.textContent = error?.code === 1 ? 'Location is blocked for this site. Allow it in the address bar to see travel times.' : error?.message && !/no location/.test(error.message) ? error.message : 'We couldn’t get your location, so travel times are off.';
    } finally { travelBusy = false; syncTravel(); }
  }
  const subscribe = subscribeButton({ getCity: () => cities.get(selectedCity)?.city ?? null });
  const chips = h('div', { class: 'ev-chips', role: 'group', 'aria-label': 'Quick filters' }, ...chipButtons, travelBtn, ...within, resetAll);
  const syncChips = () => chipDefs.forEach(([key], i) => chipButtons[i].setAttribute('aria-pressed', String(isOn(key))));
  const controls = h('div', { class: 'ev-discover-controls' },
    h('div', { class: 'ev-discover-tools' }, form, h('div', { class: 'ev-actions ev-discover-utility' }, filters, subscribe.open, eventIconLink(savedUrl, 'bookmark', 'Saved events', { class: 'btn btn-secondary ev-ib ev-discover-map-saved' }), topButton)), chips, travelNote, status, toggle);
  root.classList.add('ev-discover-page');
  root.replaceChildren(h('div', { class: 'ev-discover-header' }, top, controls), results, subscribe.dialog);
  results.addEventListener('scroll', refreshTopButton, { passive: true });
  document.addEventListener('pointerdown', outside);
  document.addEventListener('keydown', escape);
  isNarrow.addEventListener('change', syncView);
  list.addEventListener('pointerover', (ev) => { const a = ev.target.closest?.('a.ev-row'); mapCtl?.preview(a ? decodeURIComponent(a.getAttribute('href').slice(3)) : null); });
  list.addEventListener('pointerleave', () => mapCtl?.preview(null));
  update();
  syncView();
  return () => {
    voice.dispose(); globe?.destroy(); mapCtl?.destroy();
    isNarrow.removeEventListener('change', syncView);
    results.removeEventListener('scroll', refreshTopButton);
    filters.removeEventListener('toggle', fitFilters);
    window.removeEventListener('resize', fitFilters);
    window.visualViewport?.removeEventListener('resize', fitFilters);
    root.classList.remove('ev-discover-page', 'ev-map-mode');
    document.removeEventListener('pointerdown', outside);
    document.removeEventListener('keydown', escape);
  };
}
