/* In-app directions for an event venue. Optional: it works only when EVENT_GEOAPIFY_KEY (no live traffic) or EVENT_TOMTOM_KEY (live traffic) is set on the server.
   With both set, TomTom is used because it knows current traffic.
   The key never leaves the backend. The starting point comes from the person's own request, is sent to the
   routing provider once, and is not stored or logged. There is no live traffic, so times are estimates. */
import { claimProviderRequest } from './provider-budget.js';
import { venueCoordinates } from './events-core.js';

const failure = (status, message) => Object.assign(new Error(message), { status });
export const ROUTE_MODES = Object.freeze({ drive: 'drive', motorcycle: 'motorcycle', walk: 'walk' });
export const MAX_ROUTE_KM = 250;
const MAX_POINTS = 4000, MAX_STEPS = 120, MAX_TIMES = 20;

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

/** The road you spend the most distance on, so routes can be told apart ("via NH44"). */
function viaOf(list, total) {
  const by = new Map();
  list.forEach((ins, i) => {
    const name = text(ins?.street, 40) || text(ins?.roadNumbers?.[0], 20);
    if (!name) return;
    const len = (num(list[i + 1]?.routeOffsetInMeters) ?? total) - (num(ins.routeOffsetInMeters) ?? 0);
    by.set(name, (by.get(name) ?? 0) + Math.max(0, len));
  });
  return [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** TomTom's answer: the same route shape, plus live delay and the stretches that are slow. */
export function shapeTomTom(data) {
  const routes = (Array.isArray(data?.routes) ? data.routes : []).map((r, i) => shapeTomTomRoute(r, i === 0 ? MAX_POINTS : 1500)).filter(Boolean).sort((a, b) => a.seconds - b.seconds);
  if (!routes.length) return null;
  const [best, ...rest] = routes;
  return { ...best, alternatives: rest.slice(0, 2) };
}

function shapeTomTomRoute(r, maxPoints = MAX_POINTS) {
  const sum = r?.summary;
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
  const stride = Math.max(1, Math.ceil(points.length / maxPoints));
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
  const via = viaOf(list, distance);
  const traffic = [];
  for (const sec of Array.isArray(r.sections) ? r.sections : []) {
    if (String(sec?.sectionType ?? '').toUpperCase() !== 'TRAFFIC') continue;
    const level = Math.max(1, Math.min(4, Math.round(num(sec.magnitudeOfDelay) ?? 1)));
    const a = at(num(sec.startPointIndex) ?? 0), b = at(num(sec.endPointIndex) ?? 0);
    if (b > a && traffic.length < 200) traffic.push({ from: a, to: b, level, kind: text(sec.simpleCategory, 24).toLowerCase() });
  }
  return { meters: Math.round(distance), seconds: Math.round(time), via, path, steps, traffic, delaySeconds: Math.max(0, Math.round(num(sum.trafficDelayInSeconds) ?? 0)), live: true };
}

const CATEGORY = { 1: 'accident', 2: 'hazard', 3: 'hazard', 4: 'hazard', 5: 'hazard', 6: 'jam', 7: 'closure', 8: 'closure', 9: 'roadworks', 10: 'hazard', 11: 'hazard', 14: 'breakdown' };
const NEAR_M = 150, MAX_INCIDENTS = 8, MAX_BBOX_KM2 = 9000;

/** Metres from a point to the nearest part of the path, and how far along the path that is (by vertex). */
function nearPath(path, [lat, lon]) {
  const k = Math.cos(lat * Math.PI / 180);
  let best = { m: Infinity, i: 0 };
  for (let i = 0; i < path.length - 1; i++) {
    const ax = (path[i][1] - lon) * k, ay = path[i][0] - lat, bx = (path[i + 1][1] - lon) * k, by = path[i + 1][0] - lat;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy, t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const m = Math.hypot(ax + dx * t, ay + dy * t) * 111_320;
    if (m < best.m) best = { m, i };
  }
  return best;
}

/** Keep only incidents on the route itself, first along the way first. Anything odd is dropped. */
const SHAPE_M = 40;
export function shapeIncidents(data, path) {
  const out = [];
  for (const f of Array.isArray(data?.incidents) ? data.incidents : []) {
    const g = f?.geometry, p = f?.properties ?? {};
    const coords = g?.type === 'Point' ? [g.coordinates] : g?.type === 'LineString' ? g.coordinates : null;
    if (!Array.isArray(coords)) continue;
    let hit = null;
    for (const c of coords.slice(0, 60)) {
      const pin = venueCoordinates({ lat: c?.[1], lon: c?.[0] });
      if (!pin) continue;
      const n = nearPath(path, [pin.lat, pin.lon]);
      if (n.m <= NEAR_M && (!hit || n.i < hit.i)) hit = { ...n, at: [pin.lat, pin.lon] };
    }
    if (!hit) continue;
    const kind = CATEGORY[num(p.iconCategory)] ?? 'hazard';
    const say = text(p.events?.[0]?.description, 120) || ({ accident: 'Accident', closure: 'Road closed', roadworks: 'Road works', jam: 'Traffic jam', breakdown: 'Broken down vehicle' }[kind] ?? 'Hazard');
    // The coloured stretch is the route's own road between the first and last incident points that lie on it, never the incident's own line, which can run along a parallel road.
    let line = null;
    if (g.type === 'LineString') {
      const on = coords.slice(0, 200).map((c) => venueCoordinates({ lat: c?.[1], lon: c?.[0] })).filter(Boolean).map((c) => nearPath(path, [c.lat, c.lon])).filter((n) => n.m <= SHAPE_M).map((n) => n.i);
      if (on.length >= 2) line = path.slice(Math.min(...on), Math.max(...on) + 2);
    }
    out.push({ at: hit.at, ...(line && line.length > 1 ? { shape: line } : {}), kind, text: say, road: text(p.roadNumbers?.[0], 20), delaySeconds: Math.max(0, Math.round(num(p.delay) ?? 0)), level: Math.max(1, Math.min(4, Math.round(num(p.magnitudeOfDelay) ?? 1))), i: hit.i });
  }
  return out.sort((a, b) => a.i - b.i).slice(0, MAX_INCIDENTS).map(({ i, ...rest }) => rest);
}

export function shapeParking(data) {
  const out = [];
  for (const r of Array.isArray(data?.results) ? data.results : []) {
    const pin = venueCoordinates({ lat: r?.position?.lat, lon: r?.position?.lon });
    const name = text(r?.poi?.name, 60);
    if (!pin || !name) continue;
    out.push({ name, at: [pin.lat, pin.lon], meters: Math.max(0, Math.round(num(r.dist) ?? 0)), address: text(r?.address?.freeformAddress, 100) });
  }
  return out.sort((a, b) => a.meters - b.meters).slice(0, 8);
}

export function shapeTimes(data, slugs) {
  const out = [];
  for (const cell of Array.isArray(data?.data) ? data.data : []) {
    const slug = slugs[cell?.destinationIndex], sum = cell?.routeSummary, seconds = num(sum?.travelTimeInSeconds), meters = num(sum?.lengthInMeters);
    if (!slug || cell?.detailedError || seconds == null || meters == null) continue;
    out.push({ slug, seconds: Math.round(seconds), meters: Math.round(meters), delaySeconds: Math.max(0, Math.round(num(sum.trafficDelayInSeconds) ?? 0)) });
  }
  return out;
}

export function eventRouter({ env = process.env, fetcher = globalThis.fetch } = {}) {
  const key = env.EVENT_GEOAPIFY_KEY?.trim(), tomtom = env.EVENT_TOMTOM_KEY?.trim();
  const enabled = Boolean(key || tomtom), live = Boolean(tomtom);
  async function baseRoute({ from, to, mode = 'drive' }) {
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
  /* Optional extra: never lets a failure here stop the route itself. */
  async function incidentsAlong(path) {
    // Returns the provider's raw answer for the area; each route then keeps only what is on it.
    try {
      const lats = path.map((p) => p[0]), lons = path.map((p) => p[1]);
      const pad = 0.004, box = [Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad];
      const km2 = (box[2] - box[0]) * 111 * Math.cos(path[0][0] * Math.PI / 180) * (box[3] - box[1]) * 111;
      if (km2 > MAX_BBOX_KM2) return null;
      await claimProviderRequest('TOMTOM');
      const params = new URLSearchParams({ key: tomtom, bbox: box.map((n) => n.toFixed(5)).join(','), language: 'en-GB', timeValidityFilter: 'present',
        fields: '{incidents{type,geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,events{description,iconCategory},delay,roadNumbers}}}' });
      const r = await fetcher(`https://api.tomtom.com/traffic/services/5/incidentDetails?${params}`, { signal: AbortSignal.timeout(4000), redirect: 'error', headers: { Accept: 'application/json' } });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  }

  async function tomtomRoute(start, end, mode) {
    let data;
    try {
      const params = new URLSearchParams({ key: tomtom, traffic: 'true', travelMode: { drive: 'car', motorcycle: 'motorcycle', walk: 'pedestrian' }[mode], instructionsType: 'text', language: 'en-GB', sectionType: 'traffic', routeRepresentation: 'polyline', computeTravelTimeFor: 'all', routeType: 'fastest', maxAlternatives: mode === 'walk' ? '0' : '2' });
      const r = await fetcher(`https://api.tomtom.com/routing/1/calculateRoute/${start.lat},${start.lon}:${end.lat},${end.lon}/json?${params}`, { signal: AbortSignal.timeout(6000), redirect: 'error', headers: { Accept: 'application/json' } });
      if (!r.ok) throw Error();
      data = await r.json();
    } catch { throw failure(503, 'Couldn’t plan that route right now. Open it in Google Maps instead.'); }
    const shaped = shapeTomTom(data);
    if (!shaped) throw failure(404, 'No route was found. Open it in Google Maps instead.');
    const all = [shaped, ...(shaped.alternatives ?? [])];
    const raw = mode === 'walk' ? null : await incidentsAlong(all.flatMap((x) => x.path));
    for (const x of all) x.incidents = raw ? shapeIncidents(raw, x.path) : [];
    return { mode, ...shaped, live: mode !== 'walk', estimate: mode === 'walk' ? 'Walking times are estimates.' : 'Includes current traffic at the time you asked.' };
  }
  const LEAVE_BUFFER_S = 600, MAX_AHEAD_MS = 14 * 864e5;

  /** The plain route, plus when to leave to arrive before an event starts. */
  async function route({ from, to, mode = 'drive', arriveBy = null, now = new Date() }) {
    const out = await baseRoute({ from, to, mode });
    const at = arriveBy ? new Date(arriveBy) : null;
    if (!at || !Number.isFinite(at.getTime()) || at <= now || at - now > MAX_AHEAD_MS) return out;
    let seconds = out.seconds, basis = live && mode !== 'walk' ? 'now' : 'typical';
    // With a live-traffic provider, ask what the same trip looks like at the hour you would actually leave.
    if (live && mode !== 'walk' && at - now > 20 * 60_000) {
      try {
        await claimProviderRequest('TOMTOM');
        const start = venueCoordinates(from), end = venueCoordinates(to);
        const departAt = new Date(Math.max(now.getTime() + 60_000, at.getTime() - (out.seconds + LEAVE_BUFFER_S) * 1000)).toISOString().replace(/\.\d+Z$/, 'Z');
        const params = new URLSearchParams({ key: tomtom, travelMode: { drive: 'car', motorcycle: 'motorcycle' }[mode] ?? 'car', departAt, routeType: 'fastest' });
        const r = await fetcher(`https://api.tomtom.com/routing/1/calculateRoute/${start.lat},${start.lon}:${end.lat},${end.lon}/json?${params}`, { signal: AbortSignal.timeout(5000), redirect: 'error', headers: { Accept: 'application/json' } });
        const t = r.ok ? num((await r.json())?.routes?.[0]?.summary?.travelTimeInSeconds) : null;
        if (t != null && t > 0) { seconds = Math.round(t); basis = 'predicted'; }
      } catch { /* keep the estimate we already have */ }
    }
    return { ...out, leave: { by: new Date(at.getTime() - (seconds + LEAVE_BUFFER_S) * 1000).toISOString(), arriveBy: at.toISOString(), seconds, bufferSeconds: LEAVE_BUFFER_S, basis } };
  }

  /** Parking close to the venue. TomTom only; it says where parking is, not whether there is space. */
  async function parking(to) {
    if (!live) throw failure(503, 'Parking search is not available.');
    const end = venueCoordinates(to);
    if (!end) throw failure(404, 'This event has no exact venue.');
    try { await claimProviderRequest('TOMTOM'); } catch (error) { throw failure(error.status, 'Parking search is temporarily limited.'); }
    let data;
    try {
      const params = new URLSearchParams({ key: tomtom, lat: String(end.lat), lon: String(end.lon), radius: '700', limit: '12', language: 'en-GB' });
      const r = await fetcher(`https://api.tomtom.com/search/2/categorySearch/parking.json?${params}`, { signal: AbortSignal.timeout(5000), redirect: 'error', headers: { Accept: 'application/json' } });
      if (!r.ok) throw Error();
      data = await r.json();
    } catch { throw failure(503, 'Couldn’t look up parking right now.'); }
    return { places: shapeParking(data) };
  }

  /** Travel time from one starting point to many venues. Only seconds and metres come back, never coordinates. */
  async function times({ from, targets, mode = 'drive' }) {
    if (!live) throw failure(503, 'Travel times are not available.');
    const start = venueCoordinates(from);
    if (!start) throw failure(400, 'We need your location to work out travel times.');
    const near = (Array.isArray(targets) ? targets : []).filter((t) => { const p = venueCoordinates(t?.pin); return p && distanceKm(start, p) <= 200; }).slice(0, MAX_TIMES);
    if (!near.length) return { times: [] };
    try { await claimProviderRequest('TOMTOM'); } catch (error) { throw failure(error.status, 'Travel times are temporarily limited.'); }
    let data;
    try {
      const r = await fetcher(`https://api.tomtom.com/routing/matrix/2?${new URLSearchParams({ key: tomtom })}`, { method: 'POST', signal: AbortSignal.timeout(8000), redirect: 'error', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ origins: [{ point: { latitude: start.lat, longitude: start.lon } }], destinations: near.map((t) => { const p = venueCoordinates(t.pin); return { point: { latitude: p.lat, longitude: p.lon } }; }),
          options: { departAt: 'now', traffic: 'live', routeType: 'fastest', travelMode: mode === 'walk' ? 'pedestrian' : 'car' } }) });
      if (!r.ok) throw Error();
      data = await r.json();
    } catch { throw failure(503, 'Couldn’t work out travel times right now.'); }
    return { mode, times: shapeTimes(data, near.map((t) => t.slug)) };
  }

  return { enabled, live, route, parking, times };
}
