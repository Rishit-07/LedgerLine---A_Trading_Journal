import './landing-cursor-build.css';

const clamp = (n, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));
const between = (n, from, to) => clamp((n - from) / (to - from));
const ease = p => p * p * (3 - 2 * p);
const lerp = (a, b, t) => a + (b - a) * t;
const blue = ['#254ac9', '#5c95f8', '#142648', '#3062df', '#6399f4', '#253a72', '#3a70e0'];
const pointerShape = '<svg viewBox="0 0 23 27" focusable="false"><path d="M4 2.5 20 15l-7.1 1.3-3.1 7.7Z"/></svg>';

const runway = (viewport, height) => Math.max(Math.min(viewport * .74, 515), height + viewport * .13);
export function cursorBuildProgress(top, viewport, height) {
  if (!Number.isFinite(top) || !Number.isFinite(viewport) || viewport < 1) return 1;
  return between(viewport * .94 - top, 0, runway(viewport, height));
}

function arc(from, to, progress, height) {
  const t = ease(progress);
  return {
    x: lerp(from.x, to.x, t),
    y: lerp(from.y, to.y, t) - Math.sin(Math.PI * t) * height,
  };
}

function ringPoint(progress, index, width, height, viewport, ending) {
  const theta = index * Math.PI * 2 / blue.length - Math.PI * .54 + Math.min(progress / .16, 1) * .62;
  const inset = clamp(viewport * .16, 58, 135);
  const radius = clamp(Math.min(width, height, viewport) * .10, 23, 38);
  return {
    x: width * .72 + Math.cos(theta) * radius,
    y: (ending ? height - inset : inset) + Math.sin(theta) * radius,
  };
}

const pointAt = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
function offsetIn(node, card) {
  let x = 0, y = 0;
  for (let current = node; current && current !== card; current = current.offsetParent) {
    x += current.offsetLeft;
    y += current.offsetTop;
  }
  return { x, y };
}

// Measure the real line breaks once. Keep the original styled text nodes,
// line wrapping, layout and accessibility tree intact during the keystrokes.
function measureLabel(node, card) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const bounds = node.getBoundingClientRect();
  const lines = [];
  for (let text; (text = walker.nextNode()); ) {
    for (const word of text.data.matchAll(/\S+/gu)) {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      for (const box of range.getClientRects()) {
        if (!box.width || !box.height) continue;
        let line = lines.find(line => Math.abs(line.y - box.top) < box.height * .40);
        if (!line) {
          line = { y: box.top, l: box.left, r: box.right, bottom: box.bottom, chars: 0 };
          lines.push(line);
        }
        line.l = Math.min(line.l, box.left);
        line.r = Math.max(line.r, box.right);
        line.bottom = Math.max(line.bottom, box.bottom);
        line.chars += word[0].length + 1;
      }
    }
  }
  lines.sort((a, b) => a.y - b.y);
  const origin = offsetIn(node, card);
  return {
    node, origin, width: node.offsetWidth,
    lines: lines.map(({ y, l, r, bottom, chars }, i) => ({
      l: l - bounds.left, r: r - bounds.left, y: y - bounds.top,
      split: i + 1 < lines.length ? (bottom + lines[i + 1].y) / 2 - bounds.top : node.offsetHeight + 4,
      chars,
    })),
  };
}

function typeLabel(metric, elapsed) {
  const { node, lines, width, origin } = metric;
  const p = clamp(elapsed);
  if (!lines.length) return origin;
  const total = lines.reduce((sum, line) => sum + line.chars, 0);
  let count = Math.floor(total * p);
  let index = 0;
  while (index < lines.length - 1 && count >= lines[index].chars) count -= lines[index++].chars;
  const line = lines[index];
  const edge = lerp(line.l, line.r + 2, clamp(count / line.chars));
  const top = index ? lines[index - 1].split : -4;
  const right = width + 4;
  node.style.setProperty('--cursor-build-clip', p >= 1 ? 'none' : p <= 0 ? 'inset(0 100% 0 0)' :
    `polygon(-4px -4px,${right}px -4px,${right}px ${top}px,${edge}px ${top}px,${edge}px ${line.split}px,-4px ${line.split}px)`);
  return { x: origin.x + edge, y: origin.y + line.y + 3 };
}

const motionQuery = '(prefers-reduced-motion: reduce)';

function planFor(section, kind) {
  if (kind === 'audience') {
    const heading = section.querySelector(':scope > h2');
    const kicker = section.querySelector(':scope > .lp-lab');
    const tiles = [...section.querySelectorAll(':scope > .lp-grid > .lp-tile')];
    if (!heading || !kicker || tiles.length !== 4) return [];
    return [
      { target: kicker, parts: [kicker], text: [kicker] },
      { target: heading, parts: [heading], text: [heading] },
      ...tiles.map(tile => ({ target: tile, parts: [tile], text: [...tile.children] })),
    ];
  }
  const split = section.querySelector(':scope > .landing-split');
  const columns = split?.children;
  if (!columns || columns.length !== 2) return [];
  const row = (target, parts, text) => ({
    target, parts: parts.filter(Boolean), text: [...new Set(text.filter(Boolean))].filter(item => !text.some(other => other && other !== item && item.contains(other))),
  });
  const direct = (node, selector) => [...node.querySelectorAll(':scope > ' + selector)];
  if (kind === 'import') {
    const [copy, visual] = columns;
    const title = copy.querySelector('h2');
    const kicker = copy.querySelector('.lp-lab');
    const steps = direct(copy, '.lp-step');
    const caution = copy.lastElementChild;
    const demo = visual.querySelector('.lp-mt-preview');
    const tiles = [...(demo?.querySelectorAll('.lp-mt-tile') ?? [])];
    if (steps.length !== 3 || tiles.length !== 6) return [];
    return [
      row(title, [title, kicker], [title, kicker]),
      ...steps.map(step => row(step, [step], [...step.lastElementChild.children])),
      row(caution, [caution], [caution.firstElementChild]),
      row(tiles[0], [demo.querySelector('.lp-dots'), ...tiles.slice(0, 3)],
        [demo.querySelector('.lp-dots > span'), ...tiles.slice(0, 3).map(tile => tile.lastElementChild)]),
      row(tiles[3], [...tiles.slice(3), demo.lastElementChild],
        [...tiles.slice(3).map(tile => tile.lastElementChild), ...demo.lastElementChild.querySelectorAll('div > div')]),
    ];
  }
  if (kind === 'clubs') {
    const [visual, copy] = columns;
    const title = copy.querySelector('h2');
    const kicker = copy.querySelector('.lp-lab');
    const body = copy.querySelector('.lp-sub');
    const chips = copy.lastElementChild;
    const demo = visual.querySelector('.lp-dev');
    const rows = demo ? direct(demo, '.n-in') : [];
    if (rows.length !== 4 || !body) return [];
    return [
      row(demo.children[1], [demo.firstElementChild, demo.children[1], rows[0]],
        [demo.querySelector('.lp-dots > span'), demo.children[1], ...[...rows[0].children].slice(1)]),
      ...rows.slice(1).map(entry => row(entry, [entry], [...entry.children].slice(1))),
      row(title, [kicker, title], [kicker, title]),
      row(demo.lastElementChild, [demo.lastElementChild], [demo.lastElementChild]),
      row(body, [body, chips], [body, ...chips.querySelectorAll('span')]),
    ];
  }
  if (kind === 'score') {
    const [copy, demo] = columns;
    const title = copy.querySelector('h2');
    const kicker = copy.querySelector('.lp-lab');
    const body = copy.querySelector('.lp-sub');
    const bars = [...demo.querySelectorAll(':scope > div > .lp-rv')];
    if (bars.length !== 5 || !body) return [];
    const note = demo.firstElementChild.lastElementChild;
    return [
      row(title, [kicker, title], [kicker, title]),
      row(body, [body], [body]),
      ...bars.map((entry, i) => ({
        ...row(entry, [entry, i === bars.length - 1 ? note : null],
          [entry.firstElementChild, entry.lastElementChild, i === bars.length - 1 ? note : null]),
        ink: entry.children[1].firstElementChild,
      })),
    ];
  }
  return [];
}

export function mountLandingCursorBuild(card, kind) {
  if (!card?.isConnected || card.dataset.cursorBuild || !window.matchMedia || !('ResizeObserver' in window)) return;
  const media = window.matchMedia(motionQuery);
  if (media.matches || navigator.connection?.saveData === true || cursorBuildProgress(card.getBoundingClientRect().top, innerHeight, card.getBoundingClientRect().height) >= 1) return;
  // This is decorative, static sample content only. Real CTAs and the import
  // workflow are deliberately outside the animation and stay interactive.
  const plan = planFor(card, kind);
  if (plan.length < 6 || plan.length > blue.length || plan.some(entry => !entry.target || !entry.text.length)) return;
  const parts = plan.flatMap(entry => entry.parts);
  const labels = plan.flatMap(entry => entry.text);
  const inks = plan.flatMap(entry => entry.ink ? [entry.ink] : []);

  const plane = document.createElement('div');
  plane.className = 'lp-build-cursor-plane';
  plane.setAttribute('aria-hidden', 'true');
  const guides = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  guides.classList.add('lp-build-guides');
  plane.append(guides);
  const ns = guides.namespaceURI;
  const tracks = plan.map((_, i) => {
    const trace = document.createElementNS(ns, 'path');
    trace.setAttribute('stroke', blue[i]);
    trace.setAttribute('pathLength', '1');
    guides.append(trace);
    return trace;
  });
  const arrows = blue.map(color => {
    const cursor = document.createElement('span');
    cursor.className = 'lp-build-pointer';
    cursor.innerHTML = pointerShape;
    cursor.style.color = color;
    const caret = document.createElement('i');
    cursor.append(caret);
    plane.append(cursor);
    return cursor;
  });
  const lead = document.createElement('span');
  lead.className = 'lp-build-pointer lp-build-lead';
  lead.innerHTML = pointerShape;
  plane.append(lead);
  card.append(plane);
  card.dataset.cursorBuild = 'ready';
  let frame = 0, box, targets, stopped = false, last = -1;
  function resetDecorations() {
    for (const ink of inks) {
      delete ink.dataset.buildInk;
      ink.style.removeProperty('--cursor-build-ink');
    }
    for (const part of parts) {
      delete part.dataset.buildPart;
      delete part.dataset.buildCarry;
      for (const name of ['--cursor-build-opacity', '--cursor-build-x', '--cursor-build-y']) part.style.removeProperty(name);
    }
    for (const label of labels) {
      delete label.dataset.buildText;
      label.style.removeProperty('--cursor-build-clip');
    }
  }
  const stop = reachedEnd => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    window.removeEventListener('scroll', queue);
    window.removeEventListener('resize', resize);
    window.removeEventListener('pagehide', hide);
    card.removeEventListener('focusin', finishForFocus);
    media.removeEventListener('change', checkReduced);
    observer.disconnect();
    plane.remove();
    resetDecorations();
    if (reachedEnd) card.dataset.cursorBuild = 'done';
    else delete card.dataset.cursorBuild;
  };

  function finishForFocus() { stop(true); }
  function checkReduced() { if (media.matches) stop(true); }
  function hide(event) { if (!event.persisted) stop(false); }
  function resize() {
    box = undefined;
    resetDecorations();
    last = -1;
    queue();
  }
  function queue() {
    if (!stopped && !frame) frame = requestAnimationFrame(paint);
  }
  const observer = new ResizeObserver(resize);
  // offset measurements are independent of our tile scale/translation.
  function measure() {
    resetDecorations();
    const width = plane.clientWidth, height = plane.clientHeight;
    if (!width || !height) return;
    box = { width, height };
    targets = plan.map(({ target: node, parts, text, ink }, i) => {
      const origin = offsetIn(node, card);
      const type = text.map(node => measureLabel(node, card)).filter(metric => metric.lines.length);
      // Draw the top edge of the actual piece before putting it down.
      const y = origin.y + 1;
      const x = origin.x + 1;
      const w = Math.max(22, node.offsetWidth - 2);
      const h = Math.max(16, node.offsetHeight - 2);
      const steps = [{x,y},{x:x+w,y},{x:x+w,y:y+h}];
      tracks[i].setAttribute('d', `M${x} ${y}H${x+w}V${y+h}`);
      const start = clamp((origin.y - innerHeight * .40) / runway(innerHeight, height) + .24 + i % 2 * .024, .18, .66);
      const stroke = ink ? { node: ink, origin: offsetIn(ink, card), width: ink.offsetWidth, height: ink.offsetHeight } : null;
      const typeCost = type.reduce((sum, label) => sum + label.lines.reduce((n, line) => n + line.chars, 0), 0);
      return { origin, steps, start, type, parts, typingWork: typeCost + (stroke ? 15 : 0), stroke };
    });
  }
  function compose(progress, job, i) {
    const { origin, steps, start, type, parts, typingWork, stroke } = job;
    const ring = ringPoint(progress, i, box.width, box.height, innerHeight, false);
    const home = ringPoint(progress, i, box.width, box.height, innerHeight, true);
    const draw = between(progress, start, start + .055);
    const carry = ease(between(progress, start + .055, start + .12));
    const finishTyping = Math.min(.853, start + .275);
    const typed = between(progress, start + .108, finishTyping);
    const place = {x:origin.x + 4, y:origin.y + 5};
    // The trace’s pen, the dragged element, and the text caret all use
    // the same coordinates as their assigned cursor, not separate reveals.
    const [a,b,c] = steps;
    const split = (b.x-a.x) / (b.x-a.x+c.y-b.y);
    const pen = draw < split ? pointAt(a,b,draw/split) : pointAt(b,c,(draw-split)/(1-split));
    const dx = clamp(origin.x + 36, 2, box.width - 22) - origin.x;
    const dy = -22;
    const pickup = {x:place.x + dx, y:place.y + dy};
    const slide = arc(pickup, place, carry, 3);
    let where = progress < start ? arc(ring, a, between(progress, Math.max(.09,start - .14), start), 16)
      : progress < start + .055 ? pen
      : progress < start + .082 ? arc(c, slide, between(progress, start + .055, start + .082), 14)
      : slide;
    // Piece is attached only once the cursor has actually reached the pickup.
    const grabbed = ease(between(progress, start + .073, start + .088));
    const inFlight = grabbed > 0 && carry < 1;
    for (const part of parts) {
      part.dataset.buildPart = '';
      part.toggleAttribute('data-build-carry', inFlight);
      part.style.setProperty('--cursor-build-opacity', grabbed.toFixed(3));
      part.style.setProperty('--cursor-build-x', (slide.x - place.x).toFixed(1) + 'px');
      part.style.setProperty('--cursor-build-y', (slide.y - place.y).toFixed(1) + 'px');
    }
    const trace = tracks[i];
    trace.style.strokeDashoffset = (1 - draw).toFixed(3);
    trace.style.opacity = draw <= 0 ? '0' : (1 - ease(between(carry, .08, .95))).toFixed(3);
    let budget = typed * typingWork;
    let typing = false;
    let lastKey = place;
    for (const [index, label] of type.entries()) {
      if (stroke && index === 1) {
        const drawn = clamp(budget / 15);
        stroke.node.dataset.buildInk = '';
        stroke.node.style.setProperty('--cursor-build-ink', drawn.toFixed(3));
        const tip = { x: stroke.origin.x + stroke.width * drawn, y: stroke.origin.y + stroke.height / 2 };
        if (budget >= 0) lastKey = tip;
        if (budget >= 0 && budget < 15) where = tip;
        budget -= 15;
      }
      const cost = label.lines.reduce((n, line) => n + line.chars, 0);
      label.node.dataset.buildText = '';
      const ratio = budget / cost;
      const key = typeLabel(label, ratio);
      if (budget >= 0) lastKey = key;
      if (ratio >= 0 && ratio < 1 && typed > 0) {
        typing = true;
        const q = ease(between(progress, start + .108, start + .13));
        where = pointAt(slide, key, q);
      }
      budget -= cost;
    }
    if (typed >= 1) where = arc(lastKey, home, between(progress, Math.max(.76, finishTyping), .898), 25);
    return { where, typing };
  }
  function paint() {
    frame = 0;
    if (stopped) return;
    if (!card.isConnected || media.matches) { stop(false); return; }
    const rect = card.getBoundingClientRect();
    const progress = cursorBuildProgress(rect.top, innerHeight, rect.height);
    if (progress >= 1) { stop(true); return; }
    if (progress === last) return;
    last = progress;
    if (progress === 0) {
      card.dataset.cursorBuild = 'ready';
      return;
    }
    if (!box) measure();
    if (!box) return;
    card.dataset.cursorBuild = 'active';
    const inset = clamp(innerHeight * .16, 58, 135);
    const leadY = lerp(inset - 44, Math.max(inset, box.height - inset) - 44, ease(between(progress, .15, .875)));
    lead.style.transform = `translate3d(${clamp(box.width * .72 - 13, 3, box.width - 24).toFixed(1)}px,${Math.max(3, leadY).toFixed(1)}px,0)`;
    lead.style.opacity = (ease(between(progress, 0, .065)) * (1 - ease(between(progress, .92, .995)))).toFixed(3);
    const alpha = ease(between(progress, 0, .065)) * (1 - ease(between(progress, .92, .995)));
    for (let i = 0; i < arrows.length; i++) {
      const { where, typing } = targets[i] ? compose(progress, targets[i], i) : {
        where: arc(
          ringPoint(progress, i, box.width, box.height, innerHeight, false),
          ringPoint(progress, i, box.width, box.height, innerHeight, true),
          between(progress, .16, .898), 20),
        typing: false,
      };
      const pointer = arrows[i];
      pointer.toggleAttribute('data-build-typing', typing);
      const x = clamp(where.x, 2, box.width - 16);
      const y = clamp(where.y, 2, box.height - 19);
      pointer.style.transform = `translate3d(${(x-2).toFixed(1)}px,${(y-1).toFixed(1)}px,0)`;
      pointer.style.opacity = alpha.toFixed(3);
    }
  }
  observer.observe(card);
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('pagehide', hide);
  media.addEventListener('change', checkReduced);
  card.addEventListener('focusin', finishForFocus, { once: true });
  queue();
}
