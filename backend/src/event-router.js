/* In-app directions for an event venue. Optional: it works only when EVENT_GEOAPIFY_KEY is set on the server.
   The key never leaves the backend. The starting point comes from the person's own request, is sent to the
   routing provider once, and is not stored or logged. There is no live traffic, so times are estimates. */
import { claimProviderRequest } from './provider-budget.js';
import { venueCoordinates } from './events-core.js';

const failure = (status, message) => Object.assign(new Error(message), { status });
export const ROUTE_MODES = Object.freeze({ drive: 'drive', motorcycle: 'motorcycle', walk: 'walk' });
export const MAX_ROUTE_KM = 250;
const MAX_POINTS = 4000, MAX_STEPS = 120;

export function distanceKm(a, b) {
  const rad = (d) => d * Math.PI / 180, dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** Reduce the provider's answer to the few fields the map needs. Anything odd is dropped, never passed through. */
export function shapeRoute(data) {
  const feature = data?.features?.[0];
  const props = feature?.properties;
  const lines = feature?.geometry?.type === 'MultiLineString' ? feature.geometry.coordinates
    : feature?.geometry?.type === 'LineString' ? [feature.geometry.coordinates] : null;
  const distance = num(props?.distance), time = num(props?.time);
  if (!lines || distance == null || time == null) return null;
  const points = [];
  for (const line of lines) for (const c of Array.isArray(line) ? line : []) {
    const pin = venueCoordinates({ lat: c?.[1], lon: c?.[0] });
    if (pin) points.push([pin.lat, pin.lon]);
  }
  if (points.length < 2) return null;
  const stride = Math.max(1, Math.ceil(points.length / MAX_POINTS));
  const path = points.filter((_, i) => i % stride === 0 || i === points.length - 1);
  const steps = [];
  const legs = Array.isArray(props.legs) ? props.legs : [];
  legs.forEach((leg, legIndex) => {
    for (const step of Array.isArray(leg?.steps) ? leg.steps : []) {
      const say = text(step?.instruction?.text, 200);
      if (!say || steps.length >= MAX_STEPS) continue;
      // Where this step begins on the route, so the app can tell which step you are on.
      const c = lines[legIndex]?.[step.from_index], at = c ? venueCoordinates({ lat: c[1], lon: c[0] }) : null;
      steps.push({ text: say, meters: Math.max(0, Math.round(num(step.distance) ?? 0)), seconds: Math.max(0, Math.round(num(step.time) ?? 0)), at: at ? [at.lat, at.lon] : null });
    }
  });
  return { meters: Math.round(distance), seconds: Math.round(time), path, steps };
}

export function eventRouter({ env = process.env, fetcher = globalThis.fetch } = {}) {
  const key = env.EVENT_GEOAPIFY_KEY?.trim();
  const enabled = Boolean(key);
  async function route({ from, to, mode = 'drive' }) {
    if (!enabled) throw failure(503, 'In-app directions are not available. Open them in Google Maps instead.');
    const start = venueCoordinates(from);
    if (!start) throw failure(400, 'We need your location to plan a route.');
    const end = venueCoordinates(to);
    if (!end) throw failure(404, 'This event has no exact venue to route to.');
    const profile = ROUTE_MODES[mode];
    if (!profile) throw failure(400, 'Choose drive, motorcycle or walk.');
    if (distanceKm(start, end) > MAX_ROUTE_KM) throw failure(422, 'This venue is too far for in-app directions. Open them in Google Maps instead.');
    try { await claimProviderRequest('GEOAPIFY'); }
    catch (error) { throw failure(error.status, 'Directions are temporarily limited. Open them in Google Maps instead.'); }
    let data;
    try {
      const params = new URLSearchParams({ waypoints: `${start.lat},${start.lon}|${end.lat},${end.lon}`, mode: profile, details: 'instruction_details', apiKey: key });
      const r = await fetcher(`https://api.geoapify.com/v1/routing?${params}`, { signal: AbortSignal.timeout(6000), redirect: 'error', headers: { Accept: 'application/json' } });
      if (!r.ok) throw Error();
      data = await r.json();
    } catch { throw failure(503, 'Couldn’t plan that route right now. Open it in Google Maps instead.'); }
    const shaped = shapeRoute(data);
    if (!shaped) throw failure(404, 'No route was found. Open it in Google Maps instead.');
    return { mode, ...shaped, estimate: 'No live traffic. Times are estimates.' };
  }
  return { enabled, route };
}
