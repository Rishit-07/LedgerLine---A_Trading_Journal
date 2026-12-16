/* The maths behind in-app navigation. Pure, so it can be tested without a map or a phone. */
const R = 6371000, rad = (d) => d * Math.PI / 180;

export function meters(a, b) {
  const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** Cumulative metres along the path, so any position on it can be turned into "metres travelled". */
export function pathLengths(path) {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + meters(path[i - 1], path[i]));
  return cum;
}

/** The closest point on the path to `pos`: how far along it is, and how far off it you are. */
export function snap(path, cum, pos) {
  let best = { along: 0, off: Infinity };
  const k = Math.cos(rad(pos[0]));
  for (let i = 0; i < path.length - 1; i++) {
    const [aLat, aLon] = path[i], [bLat, bLon] = path[i + 1];
    const ax = (aLon - pos[1]) * k, ay = aLat - pos[0], bx = (bLon - pos[1]) * k, by = bLat - pos[0];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const p = [aLat + (bLat - aLat) * t, aLon + (bLon - aLon) * t];
    const off = meters(pos, p);
    if (off < best.off) best = { off, along: cum[i] + t * (cum[i + 1] - cum[i]) };
  }
  return best;
}

export const OFF_ROUTE_M = 120, ARRIVED_M = 40;

/** Everything the screen needs for one position fix. */
export function progress(route, cum, stepAlong, pos) {
  const total = cum[cum.length - 1];
  const s = snap(route.path, cum, pos);
  const left = Math.max(0, total - s.along);
  let step = 0;
  stepAlong.forEach((a, i) => { if (a != null && a <= s.along + 15) step = i; });
  const next = stepAlong.findIndex((a, i) => i > step && a != null);
  return {
    along: s.along, off: s.off, offRoute: s.off > OFF_ROUTE_M,
    arrived: meters(pos, route.path[route.path.length - 1]) <= ARRIVED_M,
    metersLeft: left, secondsLeft: total ? Math.round(route.seconds * left / total) : 0,
    step, toNext: next === -1 ? left : Math.max(0, stepAlong[next] - s.along),
  };
}

/** Where each step begins, in metres along the path. */
export const stepPositions = (route, cum) => route.steps.map((s) => (s.at ? snap(route.path, cum, s.at).along : null));

export function turnIcon(text = '') {
  if (/\bleft\b/i.test(text)) return 'back';
  if (/\bright\b/i.test(text)) return 'forward';
  if (/arriv|destination/i.test(text)) return 'pin';
  return 'up';
}

/** Distance as it is said aloud: rounded so it sounds natural. */
export function spokenDistance(m) {
  if (m < 950) { const r = m < 100 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 50) * 50; return `${r} metres`; }
  const km = m / 1000, r = km < 10 ? Math.round(km * 10) / 10 : Math.round(km);
  return `${r} ${r === 1 ? 'kilometre' : 'kilometres'}`;
}

export const MAX_ACCURACY_M = 100;
/** A fix this vague would make the dot jump around, so keep the last good one. The first fix is always taken. */
export const acceptFix = (prev, accuracy) => !prev || !Number.isFinite(accuracy) || accuracy <= MAX_ACCURACY_M;

/** Average speed in m/s over the last `windowMs`, from the fixes themselves. */
export function recentSpeed(fixes, now, windowMs = 60_000) {
  const use = fixes.filter((f) => now - f.t <= windowMs);
  if (use.length < 2) return null;
  const first = use[0], last = use[use.length - 1], dt = (last.t - first.t) / 1000;
  return dt >= 5 ? meters([first.lat, first.lon], [last.lat, last.lon]) / dt : null;
}

/** Time left, blending the route's own estimate with how fast you are really going. */
export function liveSeconds(g, speed) {
  if (speed == null || speed < 1.2) return g.secondsLeft;
  const w = Math.min(0.7, 0.7 * Math.min(1, speed / 6));
  return Math.round(w * (g.metersLeft / speed) + (1 - w) * g.secondsLeft);
}

/** How early to speak: at least a fixed distance, more when going fast (about 25 s ahead, and 6 s for the turn itself). */
export function promptDistances(speed, mode = 'drive') {
  const base = mode === 'walk' ? 120 : 300;
  return { far: Math.min(1200, Math.max(base, (speed ?? 0) * 25)), near: Math.max(50, (speed ?? 0) * 6) };
}

/** Which spoken prompts are due for this fix. `said` remembers what has already been spoken. */
export function duePrompts(route, g, said, mode = 'drive', speed = null) {
  const upcoming = route.steps[g.step + 1];
  if (!upcoming || g.offRoute) return [];
  const { far, near } = promptDistances(speed, mode), out = [];
  const nearKey = `${g.step + 1}:near`, farKey = `${g.step + 1}:far`;
  if (g.toNext <= near && !said.has(nearKey)) { said.add(nearKey); said.add(farKey); out.push(upcoming.text); }
  else if (g.toNext <= far && g.toNext > near && !said.has(farKey)) { said.add(farKey); out.push(`In ${spokenDistance(g.toNext)}, ${upcoming.text}`); }
  return out;
}

/** Where each incident sits along the route, in metres. */
export const incidentPositions = (route, cum) => (route.incidents ?? []).map((x) => snap(route.path, cum, x.at).along);

/** Incidents just ahead that have not been spoken yet. */
export function dueIncidents(route, positions, along, said, speed = null) {
  const reach = Math.min(1500, Math.max(500, (speed ?? 0) * 40)), out = [];
  (route.incidents ?? []).forEach((x, i) => {
    const ahead = positions[i] - along;
    if (ahead > 30 && ahead <= reach && !said.has('inc:' + i)) { said.add('inc:' + i); out.push({ text: x.text, ahead, i }); }
  });
  return out;
}

/** The server wants { lat, lon }, the map works with [lat, lon]. */
export const toPoint = ([lat, lon]) => ({ lat, lon });

/** Compass bearing in degrees (0 = north, 90 = east) from one point to another. */
export function bearingDeg(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

/** The point `m` metres along the path. */
export function pointAlong(path, cum, m) {
  const d = Math.max(0, Math.min(m, cum[cum.length - 1]));
  let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
  const seg = cum[i] - cum[i - 1], t = seg ? (d - cum[i - 1]) / seg : 0;
  return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t];
}

/** The way the route goes a little ahead of where you are: what "facing the route" means. */
export function routeBearing(path, cum, along, ahead = 80) {
  const total = cum[cum.length - 1], from = Math.min(along, Math.max(0, total - 1));
  return bearingDeg(pointAlong(path, cum, from), pointAlong(path, cum, Math.min(total, from + ahead)));
}

/** Turn from `current` toward `target` by the short way round, softened so the map eases instead of snapping. `current` may be past 360. */
export function easeBearing(current, target, k = 0.4) {
  const diff = ((target - current + 540) % 360) - 180;
  return current + diff * k;
}

const clockOf = (ms) => new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
const BASIS = { predicted: 'Based on predicted traffic for that hour.', now: 'Based on traffic right now.', typical: 'Based on a typical travel time.' };

/** What to tell someone about when to leave for an event, from the server's leave-by block. */
export function leaveText(leave, now = Date.now()) {
  if (!leave?.by) return null;
  const by = Date.parse(leave.by), start = Date.parse(leave.arriveBy);
  if (!Number.isFinite(by) || !Number.isFinite(start)) return null;
  const detail = BASIS[leave.basis] ?? BASIS.typical;
  if (by - now > 60_000) return { headline: `Leave by ${clockOf(by)}`, detail: `Starts at ${clockOf(start)}. ${detail}` };
  const late = now + leave.seconds * 1000 > start;
  return { headline: 'Leave now', detail: (late ? 'You may arrive a little after it starts. ' : `Starts at ${clockOf(start)}. `) + detail, late };
}
