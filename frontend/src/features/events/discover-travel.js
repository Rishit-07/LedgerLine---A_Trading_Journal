/* Travel times on Discover: which events to ask about, how to word the answer, and the "within N minutes" filter. */
import { formatDuration } from './discover-map-points.js';

/** In-person events with an exact venue the viewer may see, soonest first. The server accepts at most 20. */
export function travelSlugs(events, limit = 20) {
  return events.filter((e) => e.format !== 'online' && e.venuePin && Date.parse(e.startsAt) > Date.now())
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).slice(0, limit).map((e) => e.slug);
}

export const travelLabel = (t) => (t ? `${formatDuration(t.seconds)} away${t.delaySeconds >= 120 ? ` · ${formatDuration(t.delaySeconds)} traffic` : ''}` : '');

/** Keep events reachable within `minutes`. Events with no known travel time (online, city-only, not asked about) are left out. */
export const withinMinutes = (events, travel, minutes) => (minutes ? events.filter((e) => travel.get(e.slug)?.seconds <= minutes * 60) : events);
