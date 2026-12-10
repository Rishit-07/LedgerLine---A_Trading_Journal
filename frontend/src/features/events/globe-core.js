/* Orthographic globe geography and lighting; pins share the same projection as the map.
   Land is Natural Earth 110m (public domain). It knows nothing about events; pins are real buttons placed by the page with project(). */
import { geoArea, geoOrthographic, geoPath } from 'd3-geo';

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
/** Natural Earth rings are standalone land areas, each smaller than a hemisphere.
    Normalize winding on the sphere, including polygons wrapping the South Pole. */
export function prepareLand(rings) {
  return { type: 'MultiPolygon', coordinates: rings.filter((ring) => ring.length >= 3).map((ring) => {
    let closed = ring.slice();
    const [a, b] = closed[0], [c, d] = closed.at(-1);
    if (a !== c || b !== d) closed.push(closed[0]);
    if (geoArea({ type: 'Polygon', coordinates: [closed] }) > 2 * Math.PI) closed.reverse();
    return [closed];
  }) };
}

const coastlineProjection = geoOrthographic().scale(1000).translate([0, 0]).clipAngle(90).precision(1.25);
const coastlinePath = geoPath(coastlineProjection).digits(1);

/** Clip polygons against the curved horizon before projecting. Moving their far-side
    vertices outward after projection can turn oceans into the complement of Antarctica. */
export function landPath(land, view) {
  coastlineProjection.rotate([-view.lon, -view.lat]);
  return coastlinePath(land) ?? '';
}

/** Draw great-circle arcs between city centers, clipped before projection. */
export function projectCityRoutes(routes, view) {
  if (!routes.length) return '';
  coastlineProjection.rotate([-view.lon, -view.lat]);
  return coastlinePath({ type: 'MultiLineString', coordinates: routes }) ?? '';
}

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
