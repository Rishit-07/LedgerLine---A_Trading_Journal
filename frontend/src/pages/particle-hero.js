// Decorative landing-only illustration. SVG is the idle and low-motion
// renderer; a single bounded canvas is used only during an interaction.
const W = 704, H = 460, CX = 352, CY = 230;
const compact = '(max-width: 540px)';
const paths = {
  candles: '<path d="M-13-6v17m13-23v17m13-23V0"/><path fill="var(--particle-paper)" d="M-16-2h6v9h-6zm13-6h6v9h-6zm13-6h6v9h-6z"/>',
  trend: '<path d="m-21 12 12-13 9 8 19-20"/><path d="M-21 12h.01M-9-1h.01M0 7h.01M19-13h.01" stroke-width="4"/>',
  rupee: '<path d="M-10-13H10M-10-7H10M-8-13c16 0 13 14-1 14L7 14"/>',
  percent: '<circle cx="-8" cy="-8" r="4"/><circle cx="8" cy="8" r="4"/><path d="m-12 13 24-26"/>',
  bars: '<path d="M-9 10V2m9 8V-4m9 14v-20" stroke-width="4"/>',
  exchange: '<path d="M-17-5h34m-5-4 5 4-5 4M17 5h-34m5-4-5 4 5 4"/>',
  tick: '<path d="M-7-4v8M0-4v8m7-8v8"/>',
  target: '<circle r="9"/><path d="M-14 0h9m10 0h9M0-14v9m0 10v9m0-5h.01"/>',
  flag: '<path d="M-10 13v-26H13L6-6l7 6h-23"/>',
  levels: '<path d="M-13-8h27m-24 8H10M-7 8H6"/>',
  nifty: '<text y="3" text-anchor="middle">NIFTY</text>',
  sensex: '<text y="3" text-anchor="middle">SENSEX</text>',
};

const desktop = [
  ['candles', -.405, -.101, 1.62], ['trend', .195, -.349, 1.34],
  ['rupee', .348, .105, 1.09], ['percent', -.122, .388, .91],
  ['bars', .442, -.095, .81], ['exchange', -.378, .284, 1.08],
  ['tick', -.244, -.315, .70], ['tick', .235, .330, .62],
  ['target', .073, -.393, .78], ['flag', -.284, .077, .66],
  ['levels', .350, -.234, .87], ['nifty', -.288, .389, .80],
  ['sensex', .417, .366, .80],
];
const mobile = [
  ['candles', -.38, -.065, 1.36], ['trend', .215, -.325, 1.12],
  ['rupee', .388, .128, 1], ['percent', -.095, .375, .74],
  ['tick', -.335, .285, .65], ['target', -.123, -.343, .67],
  ['levels', .292, .351, .79], ['flag', .356, -.109, .60],
];

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const smooth = (v) => { const p = clamp(v, 0, 1); return p * p * (3 - 2 * p); };
export function springRemaining(t) { return t >= 1.8 ? 0 : Math.exp(-Math.max(0, t) * 3.7) * Math.cos(Math.max(0, t) * 8); }
export function pushFrom(x, y, point, radius, strength) {
  if (!point) return [x, y];
  const dx = x - point.x, dy = y - point.y, distance = Math.hypot(dx, dy);
  if (distance < .001 || distance >= radius) return [x, y];
  const k = (radius - distance) * strength / distance;
  return [x + dx * k, y + dy * k];
}

function random(seed) {
  return () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return seed / 4294967296; };
}
function inMark(x, y) {
  // The candle geometry matches the path in /ledgerline-icon.svg.
  const capX = Math.max(0, Math.abs(x - 50) - 2), capY = Math.max(0, Math.abs(y - 49) - 15);
  return capX ** 2 + capY ** 2 <= 9 ** 2
    || Math.hypot(x - 50, y - clamp(y, 16, 84)) <= 3.5
    || Math.hypot(x - clamp(x, 16, 32), y - 62) <= 3.5
    || Math.hypot(x - clamp(x, 68, 84), y - 62) <= 3.5;
}
export function logoSquares() {
  const rng = random(191);
  const squares = [];
  for (let y=12; y<=88; y+=2) for (let x=12; x<=88; x+=2) {
    if (!inMark(x,y)) continue;
    const angle = rng() * Math.PI * 2, r = Math.sqrt(rng());
    squares.push({ x:CX+(x-50)*4.45, y:CY+(y-50)*4.45, sx:CX+Math.cos(angle)*r*322,
      sy:CY+Math.sin(angle)*r*212, delay:rng()*.30, shade:Math.floor(rng()*4) });
  }
  return squares;
}

const squares = logoSquares();
const tint = ['#233bbf','#3c54d8','#6073e4','#8294ea'];
const night = ['#7c96ff','#91a8ff','#a8baff','#627ee8'];
const transform = (x, y, scale) => `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(3)})`;
const scaledMarks = (small) => (small ? mobile : desktop).map(([name,x,y,s]) =>
  ({ name, x:CX+W*x, y:CY+H*y, scale:s*(small ? .92 : 1.18) }));

function artMarkup() {
  // Four path nodes instead of hundreds of SVG nodes.
  const d = tint.map((_, shade) => squares.filter(p => p.shade === shade)
    .map(p => `M${(p.x-3.2).toFixed(1)} ${(p.y-3.2).toFixed(1)}h6.4v6.4h-6.4z`).join(''));
  const marks = (small) => scaledMarks(small).map(({name,x,y,scale}) =>
    `<g data-mark="${name}" transform="${transform(x,y,scale)}"><g class="particle-mark-ink">${paths[name]}</g></g>`).join('');
  return `<div class="particle-field" aria-hidden="true">
    <svg viewBox="0 0 ${W} ${H}" focusable="false" aria-hidden="true">
      <g class="particle-rest">${d.map((v, i) => `<path class="particle-shade-${i}" d="${v}"/>`).join('')}</g>
      <g class="particle-symbols particle-desktop">${marks(false)}</g>
      <g class="particle-symbols particle-mobile">${marks(true)}</g>
    </svg>
    <canvas aria-hidden="true"></canvas>
  </div>`;
}

export function mountParticleHero(hero, nav) {
  const stage = hero.querySelector('.ed-stage');
  if (!stage) return;
  hero.classList.add('ed-hero--particles');
  stage.replaceChildren();
  stage.insertAdjacentHTML('beforeend', artMarkup());
  const field = stage.querySelector('.particle-field');
  const canvas = field.querySelector('canvas');
  const setNavHeight = () => {
    hero.closest('#landing')?.style.setProperty('--notebook-nav-height', nav.offsetHeight + 'px');
  };
  setNavHeight();
  if ('ResizeObserver' in window) new ResizeObserver(setNavHeight).observe(nav);
  else window.addEventListener('resize', setNavHeight, { passive:true });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const small = matchMedia(compact);
  const saveData = navigator.connection?.saveData === true;
  const groups = [false, true].map((phone) => ({
    nodes: [...field.querySelectorAll(`${phone ? '.particle-mobile' : '.particle-desktop'} [data-mark]`)],
    marks: scaledMarks(phone),
  }));
  let ctx, raf = 0, visible = false, introDone = false, start = null, point = null;
  let pointerUntil = 0, activeGroup = null, activeMark = null, tapTimeout = 0;
  function highlight(next = null) {
    if (activeMark === next) return;
    activeMark?.removeAttribute('data-highlight');
    activeMark = next;
    activeMark?.setAttribute('data-highlight','');
  }
  function clearHighlight() {
    clearTimeout(tapTimeout);
    highlight();
  }
  function updateMark(point) {
    // Use the resting positions so the repulsion never toggles its own hover.
    const group = groups[small.matches ? 1 : 0];
    let nearest = null, nearestDistance = Infinity;
    group.marks.forEach((mark,i) => {
      const distance = Math.hypot(mark.x-point.x,mark.y-point.y);
      if (distance <= 22 + mark.scale*9 && distance < nearestDistance) {
        nearest = group.nodes[i];
        nearestDistance = distance;
      }
    });
    highlight(nearest);
  }
  function resetSymbols(group) {
    group?.marks.forEach((m,i) => group.nodes[i].setAttribute('transform', transform(m.x,m.y,m.scale)));
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0; point = null;
    if (start !== null) introDone = true;
    start = null;
    field.removeAttribute('data-animating');
    resetSymbols(activeGroup);
  }
  function prepare() {
    if (ctx) return true;
    ctx = canvas.getContext('2d', {alpha:true});
    return Boolean(ctx);
  }
  function live() { return visible && !document.hidden && !reduced.matches; }
  function queue() { if (!raf && live() && prepare()) raf = requestAnimationFrame(draw); }
  function draw(now) {
    raf = 0;
    if (!live()) return stop();
    if (!introDone && start === null) start = now;
    const time = introDone ? 4 : (now - start)/1000;
    if (time >= 2.35) introDone = true;
    const strength = point ? smooth((pointerUntil-now)/420) : 0;
    if (introDone && !strength) return stop();
    const width = Math.min(1250, Math.max(1, Math.round(field.clientWidth*Math.min(1.75,devicePixelRatio || 1))));
    const height = Math.max(1, Math.round(width*H/W));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width; canvas.height = height;
    }
    const group = groups[small.matches ? 1 : 0];
    if (group !== activeGroup) { resetSymbols(activeGroup); activeGroup = group; }
    ctx.setTransform(width/W,0,0,height/H,0,0);
    ctx.clearRect(0,0,W,H);
    const adapted = document.documentElement.classList.contains('dark') ? night : tint;
    for (const p of squares) {
      const t = Math.max(0,time-p.delay), k = springRemaining(t);
      let x = p.x + (p.sx-p.x)*k, y = p.y + (p.sy-p.y)*k;
      [x,y] = pushFrom(x,y,point,small.matches ? 87 : 93,strength*.54);
      const side = 6.4 + Math.max(0,k)*1.2;
      ctx.globalAlpha = .22 + .78*smooth((time+.06)/.45);
      ctx.fillStyle = adapted[p.shade];
      ctx.fillRect(x-side/2,y-side/2,side,side);
    }
    group.marks.forEach((m,i) => {
      const t = Math.max(0,time-.12-(i%4)*.08), k = springRemaining(t);
      const drift = time<2.35 ? Math.sin(t*4+i*1.7)*4*(1-smooth(t/2.1)) : 0;
      const sx = clamp(m.x + Math.sign(m.x-CX)*(60+i%3*17), 35, W-35);
      const sy = clamp(m.y + Math.sign(m.y-CY)*(46+i%4*10), 29, H-29);
      const [x,y] = pushFrom(m.x+(sx-m.x)*k,m.y+(sy-m.y)*k+drift,point,137,group.nodes[i] === activeMark ? 0 : strength*.29);
      group.nodes[i].setAttribute('transform',transform(x,y,m.scale*(1-.26*Math.max(0,k))));
    });
    field.setAttribute('data-animating','');
    queue();
  }
  function playIfReady() {
    if (!introDone && (!hero.classList.contains('has-reveal') || hero.classList.contains('is-revealed'))) queue();
  }
  field.addEventListener('pointermove', (event) => { if (event.pointerType !== 'touch') interact(event); }, {passive:true});
  field.addEventListener('pointerdown', interact, {passive:true});
  field.addEventListener('pointerleave', event => { if (event.pointerType !== 'touch') clearHighlight(); });
  field.addEventListener('pointercancel', clearHighlight);
  small.addEventListener('change', clearHighlight);

  function interact(event) {
    const box = field.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const target = {x:(event.clientX-box.left)*W/box.width,y:(event.clientY-box.top)*H/box.height};
    clearTimeout(tapTimeout);
    updateMark(target);
    if (event.pointerType === 'touch') tapTimeout = setTimeout(clearHighlight,650);
    if (!live() || saveData) return;
    point = target;
    pointerUntil = performance.now()+520;
    queue();
  }

  if (saveData) return;
  new MutationObserver(playIfReady).observe(hero,{attributes:true,attributeFilter:['class']});
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      field.toggleAttribute('data-symbol-float',visible);
      if (visible) playIfReady(); else { clearHighlight(); stop(); }
    }, {threshold:.06}).observe(field);
  } else { visible = true; field.setAttribute('data-symbol-float',''); playIfReady(); }
  reduced.addEventListener('change', () => { if (reduced.matches) stop(); else playIfReady(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else playIfReady(); });
}
