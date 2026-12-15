/* Pure helpers for the Discover map and its quick time filters. No DOM, so they are easy to test.
   A pin is exact only where the API already allows it (venuePin). Everything else sits at its city, as an area. */
import { cityKey } from './discover-filters.js';

const MAX_LAT = 85.051128;
export const validPin = (p) => Boolean(p) && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= MAX_LAT && Math.abs(p.lon) <= 180;
const byStart = (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt);

/** One map point per exact venue, and one per city for events whose venue is private. */
export function mapPoints(events) {
  const points = new Map();
  for (const e of events) {
    if (e.format !== 'in_person') continue;
    const exact = validPin(e.venuePin) ? e.venuePin : null;
    const pin = exact ?? (validPin(e.pin) ? e.pin : null);
    if (!pin) continue;
    const id = exact ? `v:${exact.lat},${exact.lon}` : `a:${cityKey(e)}`;
    if (!points.has(id)) points.set(id, { id, kind: exact ? 'venue' : 'area', lat: pin.lat, lon: pin.lon, city: e.city || '', events: [] });
    points.get(id).events.push(e);
  }
  for (const p of points.values()) p.events.sort(byStart);
  return [...points.values()].sort((a, b) => byStart(a.events[0], b.events[0]));
}

/** The cards under the map: every mappable event, soonest first, each knowing its point. */
export const mapCards = (points) => points.flatMap((point) => point.events.map((event) => ({ event, point }))).sort((a, b) => byStart(a.event, b.event));

/** Place points in a w by h box, keeping the real shape of the area. One point (or none apart) sits in the middle. */
export function project(points, w, h, pad = 28) {
  if (!points.length) return [];
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const k = Math.cos(lat0 * Math.PI / 180);
  const xs = points.map((p) => p.lon * k), ys = points.map((p) => -p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const spanX = maxX - minX, spanY = maxY - minY;
  if (spanX < 1e-9 && spanY < 1e-9) return points.map(() => ({ x: w / 2, y: h / 2 }));
  const scale = Math.min((w - pad * 2) / (spanX || 1e-9), (h - pad * 2) / (spanY || 1e-9));
  const offX = (w - spanX * scale) / 2, offY = (h - spanY * scale) / 2;
  return points.map((_, i) => ({ x: offX + (xs[i] - minX) * scale, y: offY + (ys[i] - minY) * scale }));
}

export const ymd = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((v, i) => String(v).padStart(i === 0 ? 4 : 2, '0')).join('-');
export const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; };
/** Date ranges (viewer's own calendar days) for the quick time chips. */
export function chipRanges(now = new Date()) {
  const day = now.getDay();
  const startWeekend = day === 6 || day === 0 ? now : addDays(now, 6 - day);
  const endWeekend = day === 0 ? now : addDays(startWeekend, day === 6 ? 1 : 1);
  return { today: { from: ymd(now), through: ymd(now) }, weekend: { from: ymd(startWeekend), through: ymd(endWeekend) } };
}

export const formatDistance = (meters) => (meters < 1000 ? `${Math.max(10, Math.round(meters / 10) * 10)} m` : `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`);
export function formatDuration(seconds) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim();
}
