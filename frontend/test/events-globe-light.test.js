import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { nightOpacity, sunVector, prepareLand, landPath, makeProjection, projectCityRoutes } from '../src/features/events/globe-core.js';

test('twilight dims gradually and preserves geographic features after sunset', () => {
  assert.equal(nightOpacity(1), 0);
  assert.equal(nightOpacity(-1), 0.49);
  assert.ok(nightOpacity(-0.15) > nightOpacity(0));
  assert.ok(nightOpacity(0) > nightOpacity(0.1));
  assert.ok(nightOpacity(0.1) > 0);
});
test('moving the globe rotates its sun direction without changing intensity', () => {
  const sun = { lon: 95, lat: 18 };
  const near = sunVector(sun, sun), far = sunVector({lon:-85,lat:-18}, sun);
  assert.ok(near[2] > 0.9999);
  assert.ok(far[2] < -0.9999);
  assert.ok(Math.abs(Math.hypot(...near) - 1) < 1e-8);
});

function covers(d, point) {
  let winding = 0;
  for (const [, coords] of d.matchAll(/M([^Z]*)Z/g)) {
    const ring = coords.split('L').map((xy) => xy.split(',').map(Number));
    for (const [[x1, y1], [x2, y2]] of ring.map((v,i) => [v, ring[(i+1)%ring.length]])) {
      const y = point.y * 1000;
      if ((y1 <= y && y < y2) || (y2 <= y && y < y1)) {
        if (x1 + (y-y1)*(x2-x1)/(y2-y1) > point.x * 1000) winding += y2 > y1 ? 1 : -1;
      }
    }
  }
  return winding !== 0;
}

test('South Pole rotation keeps Antarctica filled and the surrounding ocean clear', async () => {
  const land = prepareLand(JSON.parse(await readFile(new URL('../src/features/events/land-110m.json', import.meta.url), 'utf8')));
  for (const lon of [-170,-105,-35,35,105,170]) {
    const v = { lon, lat:-65 }, p = makeProjection(v.lon,v.lat), d = landPath(land,v);
    assert.equal(covers(d,p.project(lon,-87)),true, 'Antarctic land at '+lon);
    assert.equal(covers(d,p.project(lon,-53)),false, 'open Southern Ocean at '+lon);
  }
});

test('clipping excludes far-side land and aligns visible polygons with the pin projection', () => {
  const land = prepareLand([[[66,7],[66,18],[80,18],[80,7],[66,7]]]);
  const view = {lon:43,lat:20}, p = makeProjection(view.lon,view.lat);
  assert.equal(covers(landPath(land,view),p.project(72,13)),true);
  assert.equal(covers(landPath(land,view),p.project(58,13)),false);
  assert.equal(landPath(land,{lon:-107,lat:-10}),'');
});

test('connections follow the same orthographic projection and hide behind the globe',()=>{
  const a = [60,15], b = [80,22], view = {lon:40,lat:15};
  const d = projectCityRoutes([[a,b]],view);
  assert.match(d,/^M-?\d/);
  const first = d.match(/^M([^L]+)L/)[1].split(',').map(Number);
  const p = makeProjection(view.lon,view.lat).project(...a);
  assert.ok(Math.abs(first[0] - 1000 * p.x) < .1 && Math.abs(first[1] - 1000 * p.y) < .1);
  assert.equal(projectCityRoutes([[a,b]],{lon:-120,lat:-15}),'');
});
