/* A small, tile-free preview of where events are. It shows only relative positions, so it makes no
   third-party request. Tapping it opens the full map. */
import { h, icon } from './ui.js';
import { project } from './discover-map-points.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 320, H = 150;
const el = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };

export function buildMiniMap(onOpen) {
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ev-mini-svg', 'aria-hidden': 'true', focusable: 'false', preserveAspectRatio: 'xMidYMid slice' });
  const grid = el('g', { class: 'ev-mini-grid' });
  for (let x = 40; x < W; x += 40) grid.append(el('line', { x1: x, y1: 0, x2: x - 28, y2: H }));
  for (let y = 30; y < H; y += 30) grid.append(el('line', { x1: 0, y1: y, x2: W, y2: y + 14 }));
  const dots = el('g', {});
  svg.append(grid, dots);
  const label = h('span', { class: 'ev-mini-label' }, icon('map', 18), h('span', { class: 'ev-mini-title', text: 'Open map' }));
  const note = h('small', { class: 'ev-mini-note' });
  const button = h('button', { type: 'button', class: 'ev-minimap n-out', 'aria-label': 'Open the map', onclick: onOpen }, svg, label, note);
  return {
    el: button,
    update(points, eventCount, onlineCount = 0) {
      dots.replaceChildren();
      const spots = project(points, W, H, 36);
      points.forEach((p, i) => {
        const { x, y } = spots[i];
        if (p.kind === 'area') dots.append(el('circle', { cx: x, cy: y, r: 24, class: 'ev-mini-halo' }));
        dots.append(el('circle', { cx: x, cy: y, r: 7, class: 'ev-mini-dot' }));
      });
      note.textContent = (eventCount ? `${eventCount} ${eventCount === 1 ? 'event' : 'events'} on the map` : 'No events with a location') + (onlineCount ? ` · ${onlineCount} online` : '');
      button.hidden = false;
    },
  };
}
