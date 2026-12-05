import './clock.css';
/* Live clock for the dashboard and the settings preview. Two faces (a rectangular digital readout and a round analog dial),
   12 or 24 hours, and one to four places. It ticks once a second and stops by itself when it leaves the page. */
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const el = (tag, className, text) => { const e = document.createElement(tag); if (className) e.className = className; if (text !== undefined) e.textContent = text; return e; };

export const cityName = (tz) => (tz === 'local' ? 'This device' : tz === 'UTC' ? 'UTC' : tz.split('/').pop().replaceAll('_', ' '));
const zone = (tz) => (tz === 'local' ? undefined : tz);

function parts(date, tz, hours) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: zone(tz), hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', weekday: 'short', day: 'numeric', month: 'short' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const h24 = Number(p.hour) % 24;
  const h = hours === 24 ? String(h24).padStart(2, '0') : String(h24 % 12 || 12);
  return { h24, h, m: p.minute, s: p.second, ampm: h24 < 12 ? 'AM' : 'PM', date: `${p.weekday} ${p.day} ${p.month}` };
}

function digital(place, prefs, size) {
  const box = el('div', 'ck-digital n-in');
  const time = el('div', 'ck-time'); const h = el('span'); const m = el('span'); const s = el('span', 'ck-sec'); const ap = el('span', 'ck-ampm');
  time.append(h, el('i', 'ck-colon', ':'), m);
  if (prefs.seconds) time.append(el('i', 'ck-colon', ':'), s);
  if (prefs.hours === 12) time.append(ap);
  const meta = el('div', 'ck-meta'); const city = el('span', 'ck-city', cityName(place.tz)); const date = el('span', 'ck-date');
  meta.append(city); if (size !== 'S') meta.append(date);
  box.append(time, meta);
  return { node: box, tick(now) { const p = parts(now, place.tz, prefs.hours); h.textContent = p.h; m.textContent = p.m; s.textContent = p.s; ap.textContent = p.ampm; date.textContent = p.date; } };
}

function analog(place, prefs, size) {
  const wrap = el('figure', 'ck-analog');
  const dial = svg('svg', { viewBox: '0 0 100 100', class: 'ck-dial', role: 'img' });
  dial.append(svg('circle', { cx: 50, cy: 50, r: 47, class: 'ck-rim' }));
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0, a = (i * 6 * Math.PI) / 180, r1 = major ? 39 : 43, r2 = 45;
    dial.append(svg('line', { x1: 50 + r1 * Math.sin(a), y1: 50 - r1 * Math.cos(a), x2: 50 + r2 * Math.sin(a), y2: 50 - r2 * Math.cos(a), class: major ? 'ck-tick ck-major' : 'ck-tick' }));
  }
  if (size !== 'S') for (const [n, x, y] of [[12, 50, 27], [3, 73, 50], [6, 50, 73], [9, 27, 50]]) {
    const t = svg('text', { x, y, class: 'ck-num', 'text-anchor': 'middle', 'dominant-baseline': 'central' }); t.textContent = String(n); dial.append(t);
  }
  const hand = (cls, len) => { const l = svg('line', { x1: 50, y1: 54, x2: 50, y2: 50 - len, class: cls }); dial.append(l); return l; };
  const hh = hand('ck-hand ck-hour', 22), mm = hand('ck-hand ck-minute', 33), ss = prefs.seconds ? hand('ck-hand ck-second', 37) : null;
  dial.append(svg('circle', { cx: 50, cy: 50, r: 2.6, class: 'ck-pin' }));
  const caption = el('figcaption', 'ck-cap'); const city = el('strong', '', cityName(place.tz)); const txt = el('span');
  caption.append(city, txt); wrap.append(dial, caption);
  return { node: wrap, tick(now) {
    const p = parts(now, place.tz, prefs.hours);
    hh.setAttribute('transform', `rotate(${(p.h24 % 12) * 30 + Number(p.m) * 0.5} 50 50)`);
    mm.setAttribute('transform', `rotate(${Number(p.m) * 6 + Number(p.s) * 0.1} 50 50)`);
    ss?.setAttribute('transform', `rotate(${Number(p.s) * 6} 50 50)`);
    txt.textContent = `${p.h}:${p.m}${prefs.hours === 12 ? ' ' + p.ampm : ''} ${p.date}`;
    dial.setAttribute('aria-label', `${cityName(place.tz)}, ${p.h}:${p.m}${prefs.hours === 12 ? ' ' + p.ampm : ''}`);
  } };
}

export function createClock(prefs, size = 'M') {
  const root = el('div', 'ck-root'); root.dataset.face = prefs.face; root.dataset.count = String(prefs.places.length);
  const places = size === 'S' ? prefs.places.slice(0, 1) : prefs.places;
  const faces = places.map((place) => (prefs.face === 'analog' ? analog : digital)(place, prefs, size));
  root.append(...faces.map((f) => f.node));
  const tick = () => { const now = new Date(); for (const f of faces) f.tick(now); };
  tick();
  const timer = setInterval(() => { if (!root.isConnected) { clearInterval(timer); return; } tick(); }, 1000);
  // Drawn before it is attached: give it a moment, then stop if nobody ever attached it.
  setTimeout(() => { if (!root.isConnected) clearInterval(timer); }, 2000);
  return root;
}
