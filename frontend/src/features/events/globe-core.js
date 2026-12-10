/* A dependency free orthographic globe drawn as SVG: land, graticule, day and night, and a unit-vector projection.
   Land is Natural Earth 110m (public domain). It knows nothing about events; pins are real buttons placed by the page with project(). */
const RAD = Math.PI / 180;
const vec = (lon, lat) => { const cl = Math.cos(lat * RAD); return [cl * Math.sin(lon * RAD), Math.sin(lat * RAD), cl * Math.cos(lon * RAD)]; };

/** The view looks at (lon0, lat0). Returns screen coordinates in -1..1 and whether the point faces the viewer. */
export function makeProjection(lon0, lat0) {
  const l = lon0 * RAD, p = lat0 * RAD;
  const sl = Math.sin(l), cl = Math.cos(l), sp = Math.sin(p), cp = Math.cos(p);
  const rotate = ([x, y, z]) => { const x1 = x * cl - z * sl, z1 = x * sl + z * cl; return [x1, y * cp - z1 * sp, y * sp + z1 * cp]; };
  return { rotate, project: (lon, lat) => { const [x, y, z] = rotate(vec(lon, lat)); return { x, y: -y, visible: z > 0.02, z }; } };
}

/** The sun's position on the globe at a given moment: { lon, lat } of the point where it is overhead. */
export function subsolar(date = new Date()) {
  const d = date.getTime() / 864e5 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  let lon = ra / RAD - gmst * 15; lon = ((lon + 540) % 360) - 180;
  return { lon, lat: dec / RAD };
}

const fmt = (n) => n.toFixed(1);
/** Turns a ring of 3D points into SVG path runs, keeping the front hemisphere. Edges that cross the rim get an exact crossing point.
    `inside(pointOnRim)` chooses which way to close a run along the rim. */
function runs(points, inside) {
  const out = [];
  const n = points.length;
  let cur = null, first = null;
  const cross = (a, b) => { const t = a[2] / (a[2] - b[2]); const v = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0]; const m = Math.hypot(v[0], v[1]) || 1; return [v[0] / m, v[1] / m, 0]; };
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    const av = a[2] >= 0, bv = b[2] >= 0;
    if (av) { if (!cur) cur = [a]; else cur.push(a); }
    if (av !== bv) {
      const c = cross(a, b);
      if (av) { cur.push(c); out.push(cur); cur = null; } else { cur = [c]; }
    }
  }
  if (cur) { if (out.length && points[0][2] >= 0 && out[0]) { out[0] = cur.concat(out[0]); } else out.push(cur); }
  const toXY = (p) => [p[0], -p[1]];
  return out.map((r) => {
    const pts = r.map(toXY);
    const s = r[0], e = r[r.length - 1];
    let d = 'M' + pts.map(([x, y]) => fmt(x * 1000) + ' ' + fmt(y * 1000)).join('L');
    if (Math.abs(Math.hypot(s[0], s[1]) - 1) < 1e-3 && Math.abs(Math.hypot(e[0], e[1]) - 1) < 1e-3 && s !== e) {
      let a0 = Math.atan2(e[1], e[0]), a1 = Math.atan2(s[1], s[0]);
      let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
      const mid = a0 + da / 2, midPoint = [Math.cos(mid), Math.sin(mid), 0];
      if (inside && !inside(midPoint)) da = da > 0 ? da - 2 * Math.PI : da + 2 * Math.PI;
      const steps = Math.max(2, Math.ceil(Math.abs(da) / 0.08));
      for (let i = 1; i <= steps; i++) { const a = a0 + da * i / steps; d += 'L' + fmt(Math.cos(a) * 1000) + ' ' + fmt(Math.sin(a) * 1000); }
    }
    return d + 'Z';
  });
}

/** Rings of [lon, lat] become rings of unit vectors, with extra points along each edge (great circle steps of `step` degrees)
    so long coastline edges bend with the sphere instead of cutting across it. Done once, after the data loads. */
export function prepareLand(land, step = 3) {
  return land.map((ring) => {
    const v = ring.map(([lo, la]) => vec(lo, la)), out = [];
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length];
      const ang = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
      const n = Math.max(1, Math.ceil(ang / (step * RAD)));
      for (let k = 0; k < n; k++) {
        const t = k / n, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], m = Math.hypot(...p) || 1;
        out.push([p[0] / m, p[1] / m, p[2] / m]);
      }
    }
    return out;
  });
}

/** Land path data for the current view, from prepareLand(). Points on the far side are pushed out past the rim along their
    direction, so one circular clip trims every ring and no ring needs closing by hand. */
export function landPath(rings, view) {
  const { rotate } = makeProjection(view.lon, view.lat);
  const parts = [];
  for (const ring of rings) {
    let d = '', any = false;
    for (let i = 0; i < ring.length; i++) {
      let [x, y, z] = rotate(ring[i]);
      if (z >= 0) any = true;
      else { const r = Math.hypot(x, y) || 1, k = (1 + 1.2 * -z) / r; x *= k; y *= k; }
      d += (i ? 'L' : 'M') + fmt(x * 1000) + ' ' + fmt(-y * 1000);
    }
    if (any) parts.push(d + 'Z');
  }
  return parts.join('');
}

/** The night side as one path: a 90 degree cap around the point opposite the sun. */
export function nightPath(view, sun) {
  const { rotate } = makeProjection(view.lon, view.lat);
  const anti = vec(sun.lon + 180, -sun.lat), s = vec(sun.lon, sun.lat);
  const ref = Math.abs(anti[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(anti, ref)), w = cross(anti, u);
  const ring = [];
  for (let i = 0; i < 180; i++) { const t = (i / 180) * 2 * Math.PI; ring.push(rotate([0, 1, 2].map((k) => u[k] * Math.cos(t) + w[k] * Math.sin(t)))); }
  const eye = rotate(vec(view.lon, view.lat)); // the viewer's own direction: straight at the screen
  const viewer = vec(view.lon, view.lat);
  const nightHere = viewer[0] * s[0] + viewer[1] * s[1] + viewer[2] * s[2] < 0;
  void eye;
  if (ring.every((p) => p[2] < 0)) return nightHere ? 'M0 -1000A1000 1000 0 1 1 0 1000A1000 1000 0 1 1 0 -1000Z' : '';
  if (ring.every((p) => p[2] >= 0)) return 'M' + ring.map((p) => fmt(p[0] * 1000) + ' ' + fmt(-p[1] * 1000)).join('L') + 'Z';
  const rs = rotate(s);
  return runs(ring, (m) => m[0] * rs[0] + m[1] * rs[1] < 0).join('');
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const m = Math.hypot(...v) || 1; return v.map((x) => x / m); };

/** Graticule lines every `step` degrees, as path data in the same -1000..1000 space. */
export function graticulePath(view, step = 30) {
  const { rotate } = makeProjection(view.lon, view.lat);
  let d = '';
  const trace = (pts) => { let pen = false; for (const [lo, la] of pts) { const [x, y, z] = rotate(vec(lo, la)); if (z < 0) { pen = false; continue; } d += (pen ? 'L' : 'M') + fmt(x * 1000) + ' ' + fmt(-y * 1000); pen = true; } };
  for (let lon = -180; lon < 180; lon += step) trace(Array.from({ length: 73 }, (_, i) => [lon, -90 + i * 2.5]));
  for (let lat = -60; lat <= 60; lat += step) trace(Array.from({ length: 145 }, (_, i) => [-180 + i * 2.5, lat]));
  return d;
}

/** Sun direction in the viewer's orthographic coordinate space. */
export function sunVector(view, sun) {
  return makeProjection(view.lon, view.lat).rotate(vec(sun.lon, sun.lat));
}

/** Smooth twilight across the solar terminator; never a flat dark wedge. */
export function nightOpacity(solarDot) {
  const dawn = Math.min(1, Math.max(0, (solarDot + 0.25) / 0.44));
  return 0.49 * (1 - dawn * dawn * (3 - 2 * dawn));
}
