const normalize = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const cityKey = (e) => e.format === 'in_person' && e.city ? [e.city, e.country || ''].join('|') : '';

export function discoverLocations(events) {
  const locations = new Map();
  for (const e of events) {
    const key = cityKey(e);
    if (key) locations.set(key, [e.city, e.country].filter(Boolean).join(', '));
  }
  return [...locations].sort((a, b) => a[1].localeCompare(b[1]));
}

export function localEventDay(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((value, i) => String(value).padStart(i === 0 ? 4 : 2, '0')).join('-');
}

export function discoverResults(events, { query = '', format = '', location = '', week = false, going = false, following = false, saved = false, from = '', through = '' } = {}, now = Date.now()) {
  const terms = normalize(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  return events.filter((e) => {
    if (format && e.format !== format) return false;
    if (location && cityKey(e) !== location) return false;
    if (from || through) {
      const day = localEventDay(e.startsAt);
      if (!day || (from && day < from) || day > (through || from)) return false;
    }
    if (week && Date.parse(e.startsAt) >= now + 7 * 864e5) return false;
    if (going && !e.myRole && !['going','checked_in','pending','waitlisted','offered'].includes(e.myStatus)) return false;
    if (following && e.following !== true) return false;
    if (saved && e.saved !== true) return false;
    // Do not index a venue address that this viewer is not allowed to see.
    const content = normalize([e.title, e.city, e.country, e.host, e.venue, e.format === 'online' ? 'online virtual' : 'in person'].join(' '));
    return terms.every((t) => content.includes(t));
  });
}

/** One map pin per city. The timeline below it shows only the matching events. */
export function groupDiscoverPins(events) {
  const cities = new Map();
  for (const event of events) {
    const key = cityKey(event);
    if (!key || !event.pin) continue;
    if (!cities.has(key)) cities.set(key, { slug: key, city: event.city, country: event.country, pin: event.pin, events: [] });
    cities.get(key).events.push(event);
  }
  for (const group of cities.values()) {
    group.events.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    group.mine = group.events.some(e => e.myRole || ['going', 'checked_in'].includes(e.myStatus));
    const n = group.events.length;
    group.title = `${n} ${n === 1 ? 'event' : 'events'} in ${group.city}`;
  }
  return cities;
}

/** Draw connections only between cities on this viewer's own confirmed/hosted
    schedule. This doesn't imply social connections or show anyone's location. */
export function myEventCityRoutes(cities, selected = null) {
  const mine = [...cities].filter(city => city.mine);
  const from = mine.find(city => city.slug === selected) ?? mine[0];
  if (!from) return [];
  const coord = city => [city.pin.lon, city.pin.lat];
  return mine.filter(city => city.slug !== from.slug).slice(0, 4).map(city => [coord(from), coord(city)]);
}
