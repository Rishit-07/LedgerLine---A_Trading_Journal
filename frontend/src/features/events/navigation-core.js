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
    off: s.off, offRoute: s.off > OFF_ROUTE_M,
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

/** Which spoken prompts are due for this fix. `said` remembers what has already been spoken. */
export function duePrompts(route, g, said, mode = 'drive') {
  const upcoming = route.steps[g.step + 1];
  if (!upcoming || g.offRoute) return [];
  const far = mode === 'walk' ? 120 : 300, out = [];
  const near = `${g.step + 1}:near`, ahead = `${g.step + 1}:far`;
  if (g.toNext <= 60 && !said.has(near)) { said.add(near); said.add(ahead); out.push(upcoming.text); }
  else if (g.toNext <= far && g.toNext > 60 && !said.has(ahead)) { said.add(ahead); out.push(`In ${spokenDistance(g.toNext)}, ${upcoming.text}`); }
  return out;
}
