/* In-app directions for an event venue. Optional: it works only when EVENT_GEOAPIFY_KEY (no live traffic) or EVENT_TOMTOM_KEY (live traffic) is set on the server.
   With both set, TomTom is used because it knows current traffic.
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

/** TomTom's answer: the same route shape, plus live delay and the stretches that are slow. */
export function shapeTomTom(data) {
  const r = data?.routes?.[0], sum = r?.summary;
  const distance = num(sum?.lengthInMeters), time = num(sum?.travelTimeInSeconds);
  if (!r || distance == null || time == null) return null;
  const raw = [];
  for (const leg of Array.isArray(r.legs) ? r.legs : []) for (const c of Array.isArray(leg?.points) ? leg.points : []) {
    const pin = venueCoordinates({ lat: c?.latitude, lon: c?.longitude });
    if (pin) raw.push([pin.lat, pin.lon]); else raw.push(null);
  }
  const points = raw.filter(Boolean);
  if (points.length < 2) return null;
  const toClean = (i) => { let n = 0; for (let k = 0; k < i && k < raw.length; k++) if (raw[k]) n++; return n; };
  const stride = Math.max(1, Math.ceil(points.length / MAX_POINTS));
  const path = points.filter((_, i) => i % stride === 0 || i === points.length - 1);
  const at = (i) => { const j = Math.min(points.length - 1, toClean(i)); return Math.min(path.length - 1, Math.ceil(j / stride)); };
  const steps = [];
  const list = Array.isArray(r.guidance?.instructions) ? r.guidance.instructions : [];
  list.forEach((ins, i) => {
    const say = text(ins?.message, 200);
    if (!say || steps.length >= MAX_STEPS) return;
    const here = num(ins.routeOffsetInMeters) ?? 0, next = num(list[i + 1]?.routeOffsetInMeters) ?? distance;
    const pin = ins.point ? venueCoordinates({ lat: ins.point.latitude, lon: ins.point.longitude }) : null;
    steps.push({ text: say, meters: Math.max(0, Math.round(next - here)), seconds: Math.max(0, Math.round((num(list[i + 1]?.travelTimeInSeconds) ?? time) - (num(ins.travelTimeInSeconds) ?? 0))), at: pin ? [pin.lat, pin.lon] : (points[Math.min(points.length - 1, toClean(num(ins.pointIndex) ?? 0))] ?? null) });
  });
  const traffic = [];
  for (const sec of Array.isArray(r.sections) ? r.sections : []) {
    if (sec?.sectionType !== 'TRAFFIC') continue;
    const level = Math.max(1, Math.min(4, Math.round(num(sec.magnitudeOfDelay) ?? 1)));
    const a = at(num(sec.startPointIndex) ?? 0), b = at(num(sec.endPointIndex) ?? 0);
    if (b > a && traffic.length < 200) traffic.push({ from: a, to: b, level, kind: text(sec.simpleCategory, 24).toLowerCase() });
  }
  return { meters: Math.round(distance), seconds: Math.round(time), path, steps, traffic, delaySeconds: Math.max(0, Math.round(num(sum.trafficDelayInSeconds) ?? 0)), live: true };
}

export function eventRouter({ env = process.env, fetcher = globalThis.fetch } = {}) {
  const key = env.EVENT_GEOAPIFY_KEY?.trim(), tomtom = env.EVENT_TOMTOM_KEY?.trim();
  const enabled = Boolean(key || tomtom), live = Boolean(tomtom);
  async function route({ from, to, mode = 'drive' }) {
    if (!enabled) throw failure(503, 'In-app directions are not available. Open them in Google Maps instead.');
    const start = venueCoordinates(from);
    if (!start) throw failure(400, 'We need your location to plan a route.');
    const end = venueCoordinates(to);
    if (!end) throw failure(404, 'This event has no exact venue to route to.');
    const profile = ROUTE_MODES[mode];
    if (!profile) throw failure(400, 'Choose drive, motorcycle or walk.');
    if (distanceKm(start, end) > MAX_ROUTE_KM) throw failure(422, 'This venue is too far for in-app directions. Open them in Google Maps instead.');
    try { await claimProviderRequest(live ? 'TOMTOM' : 'GEOAPIFY'); }
    catch (error) { throw failure(error.status, 'Directions are temporarily limited. Open them in Google Maps instead.'); }
    if (live) return tomtomRoute(start, end, mode);
    let data;
    try {
      const params = new URLSearchParams({ waypoints: `${start.lat},${start.lon}|${end.lat},${end.lon}`, mode: profile, details: 'instruction_details', apiKey: key, ...(profile === 'drive' ? { traffic: 'approximated' } : {}) });
      const r = await fetcher(`https://api.geoapify.com/v1/routing?${params}`, { signal: AbortSignal.timeout(6000), redirect: 'error', headers: { Accept: 'application/json' } });
      if (!r.ok) throw Error();
      data = await r.json();
    } catch { throw failure(503, 'Couldn’t plan that route right now. Open it in Google Maps instead.'); }
    const shaped = shapeRoute(data);
    if (!shaped) throw failure(404, 'No route was found. Open it in Google Maps instead.');
    return { mode, ...shaped, estimate: profile === 'drive' ? 'No live traffic feed. Times allow for typical congestion.' : 'No live traffic. Times are estimates.' };
  }
  async function tomtomRoute(start, end, mode) {
    let data;
    try {
      const params = new URLSearchParams({ key: tomtom, traffic: 'true', travelMode: { drive: 'car', motorcycle: 'motorcycle', walk: 'pedestrian' }[mode], instructionsType: 'text', language: 'en-GB', sectionType: 'traffic', routeRepresentation: 'polyline', computeTravelTimeFor: 'all' });
      const r = await fetcher(`https://api.tomtom.com/routing/1/calculateRoute/${start.lat},${start.lon}:${end.lat},${end.lon}/json?${params}`, { signal: AbortSignal.timeout(6000), redirect: 'error', headers: { Accept: 'application/json' } });
      if (!r.ok) throw Error();
      data = await r.json();
    } catch { throw failure(503, 'Couldn’t plan that route right now. Open it in Google Maps instead.'); }
    const shaped = shapeTomTom(data);
    if (!shaped) throw failure(404, 'No route was found. Open it in Google Maps instead.');
    return { mode, ...shaped, live: mode !== 'walk', estimate: mode === 'walk' ? 'Walking times are estimates.' : 'Includes current traffic at the time you asked.' };
  }
  return { enabled, live, route };
}
