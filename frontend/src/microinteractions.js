const preference = '(prefers-reduced-motion: reduce)';
const spring = 'cubic-bezier(.18,.85,.26,1.08)';
const settle = 'cubic-bezier(.2,.75,.25,1)';
const controls = 'button, [role="button"], a.btn, summary, input[type="button"], input[type="submit"]';
const tablists = '[role="tablist"], .ws-segments, .community-tabs, [data-motion-tabs]';
const selected = '[aria-selected="true"], [aria-pressed="true"], [aria-current="page"]';
const playing = new WeakMap();
const running = new Set();
const counts = new Map();
const glyphRuns = new Set();
let morphEngine;
const reduced = () => typeof matchMedia !== 'function' || matchMedia(preference).matches;

// Never make a feature depend on the availability of motion APIs.
/** Separate channels let a control release immediately while its glyph or surrounding row animates. */
function play(node, channel, frames, duration, easing = spring) {
  if (!node?.isConnected || !node.animate || reduced()) return null;
  let stack = playing.get(node);
  if (!stack) playing.set(node, stack = new Map());
  const old = stack.get(channel);
  const action = node.animate(frames, { duration, easing });
  stack.set(channel, action);
  running.add(action);
  old?.cancel();
  const clean = () => {
    running.delete(action);
    if (stack.get(channel) === action) stack.delete(channel);
  };
  void action.finished.then(clean, clean);
  return action;
}

export function motionIcon(node, from) {
  play(node, 'icon', [{opacity:.55, scale:'.85'}, {opacity:1, scale:'1'}], 240);
  const path = node.firstElementChild, to = path?.getAttribute('d');
  if (reduced() || !from || !to || from === to) return;
  morphEngine ??= Promise.all([import('gsap'), import('gsap/MorphSVGPlugin')]).then(([{gsap},{MorphSVGPlugin}]) => {
    gsap.registerPlugin(MorphSVGPlugin);
    return gsap;
  }).catch(() => null);
  const started = performance.now();
  void morphEngine.then(gsap => {
    if (!gsap || !node.isConnected || reduced() || performance.now() - started > 260) return;
    path.setAttribute('d', from);
    let tween;
    const finish = () => {
      tween?.kill();
      path.setAttribute('d', to);
      glyphRuns.delete(finish);
    };
    glyphRuns.add(finish);
    tween = gsap.to(path, { morphSVG: {shape:to, type:'linear'}, duration:.23, ease:'power2.out', onComplete:finish });
  });
}

// Preserve the original display string, including currency, grouping, and sign.
const metricPattern = /^([^\d]*)(\d[\d,]*)(\.\d+)?([^\d]*)$/u;
const digitShape = segment => (segment ?? '').replace(/\d/g, '0');
export function metricReels(value, previous, { actualOnly = false } = {}) {
  const target = String(value).match(metricPattern);
  if (!target || value.length > 22) return null;
  let before = String(previous ?? '').match(metricPattern);
  const [, prefix, whole, decimal = '', suffix] = target;
  // Only reuse old glyphs when the sign, units, and the full number shape match.
  if (actualOnly && before && (
    before[1] !== prefix || before[4] !== suffix ||
    digitShape(before[2]) !== digitShape(whole) || digitShape(before[3]) !== digitShape(decimal)
  )) before = null;
  const initial = before?.[2].replaceAll(',', '') ?? '';
  const offset = initial.length - whole.replaceAll(',', '').length;
  const oldFraction = before?.[3]?.slice(1) ?? '';
  let place = 0;
  const reel = (to, from) => {
    if (actualOnly && from == null) return { from: null, to: +to };
    from ??= '0';
    return to === from ? to : { from: +from, to: +to };
  };
  return [prefix, ...[...whole].map(char => char === ',' ? char : reel(char, initial[offset + place++])),
    ...[...decimal].map((char, i) => i === 0 ? char : reel(char, oldFraction[i - 1])), suffix];
}

// The real metric remains readable to assistive tech. Only the decorative reels roll.
export function countMetric(node, formatted, previous, options) {
  const value = formatted == null ? '' : String(formatted);
  counts.get(node)?.();
  node.textContent = value;
  if (reduced() || !node.animate || value === previous) return node;
  const cells = metricReels(value, previous, options);
  if (!cells?.some(cell => typeof cell === 'object')) return node;
  const actual = document.createElement('span');
  actual.textContent = value;
  const visual = document.createElement('span');
  visual.className = 'mi-count';
  visual.setAttribute('aria-hidden', 'true');
  node.dataset.miCounter = '';
  node.replaceChildren(actual, visual);
  const tracks = [];
  for (const cell of cells) {
    if (typeof cell === 'string') { visual.append(cell); continue; }
    const mask = document.createElement('span');
    const track = document.createElement('span');
    mask.className = 'mi-reel';
    // The static target reserves its exact width; the moving track overlays it.
    const measure = document.createElement('span');
    measure.className = 'mi-reel-size';
    measure.textContent = cell.to;
    track.className = 'mi-reel-track';
    const distance = options?.actualOnly ? 1 : Math.abs(cell.to - cell.from);
    const direction = Math.sign(cell.to - cell.from);
    for (let step = 0; step <= distance; step++) {
      const digit = document.createElement('span');
      // An entering place rolls in from a blank, not a made-up zero.
      digit.textContent = options?.actualOnly
        ? (step ? cell.to : cell.from ?? '')
        : cell.from + step * direction;
      track.append(digit);
    }
    mask.append(measure, track);
    visual.append(mask);
    tracks.push({ track, distance });
  }
  const revealTogether = options?.actualOnly && cells.every(cell => typeof cell === 'string' || cell.from === null);
  let frame;
  let animations = [];
  const end = () => {
    if (counts.get(node) !== end) return;
    counts.delete(node);
    cancelAnimationFrame(frame);
    for (const animation of animations) animation.cancel();
    actual.classList.remove('mi-count-value');
    visual.remove();
  };
  counts.set(node, end);
  frame = requestAnimationFrame(() => {
    if (!node.isConnected || visual.parentElement !== node || reduced() || !node.getClientRects().length) { end(); return; }
    try {
      animations = tracks.map(({ track, distance }, i) => track.animate(
        [{ transform: 'translateY(0)' }, { transform: `translateY(-${distance}lh)` }],
        { duration: 310, delay: revealTogether ? 0 : Math.min(i, 8) * 16, easing: settle, fill: 'both' },
      ));
      actual.classList.add('mi-count-value');
      visual.classList.add('mi-count-active');
      void Promise.all(animations.map(animation => animation.finished)).then(end, end);
    } catch { end(); }
  });
  return node;
}

/** Capture keyed layout before a real reorder, then move the actual rows, not copies. */
export function captureMotionLayout(scope, selector, key) {
  if (!scope || reduced()) return () => {};
  const before = new Map();
  const items = [...scope.querySelectorAll(selector)];
  for (const item of items) {
    const id = key(item);
    if (id == null || !item.getClientRects().length) continue;
    before.set(id, item.getBoundingClientRect());
  }
  for (const item of items) playing.get(item)?.get('layout')?.cancel();
  return () => {
    for (const item of scope.querySelectorAll(selector)) {
      const previous = before.get(key(item));
      if (!previous || !item.getClientRects().length) continue;
      const { left, top } = item.getBoundingClientRect();
      const x = previous.left - left, y = previous.top - top;
      if (Math.hypot(x, y) > 1) {
        play(item, 'layout', [{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], 300);
      }
    }
  };
}

export function acknowledgeUndo(node) {
  play(node, 'undo', [{opacity:.64, translate:'0 5px'}, {opacity:1, translate:'0 0'}], 250);
}

export function initMicrointeractions(root = document.body) {
  if (typeof ResizeObserver !== 'function' || typeof MutationObserver !== 'function') return () => {};
  const controller = new AbortController(), { signal } = controller;
  const media = matchMedia(preference);
  const desktop = matchMedia('(hover:hover) and (pointer:fine)');
  const tabs = new WeakMap();
  const activatedSwitches = new WeakMap();
  let pressed, pointerId, latest, hover, hoverFrame = 0, nextPoint;
  const observedGroups = new Set();
  const queuedGroups = new Set();
  let groupFrame = 0;

  function getControl(target) {
    const item = target.closest?.(controls);
    return item && !item.matches(':disabled,[aria-disabled="true"],[data-motion="off"]') ? item : null;
  }
  function release(item = pressed) {
    if (item?.hasAttribute('data-mi-press')) {
      const from = item.isConnected ? getComputedStyle(item).scale : '.96';
      item.removeAttribute('data-mi-press');
      playing.get(item)?.get('press')?.cancel();
      if (item.isConnected) play(item, 'press', [{scale:from},{scale:getComputedStyle(item).scale}], 200);
    }
    if (pressed === item) { pressed = null; pointerId = null; }
  }
  function down(item) {
    const from = getComputedStyle(item).scale;
    item.dataset.miPress = '';
    play(item, 'press', [{scale:from},{scale:'.96'}], 95, settle);
  }
  function remember(item) {
    if (!item) return;
    latest = { at: performance.now(), rect: item.getBoundingClientRect() };
    if (item.matches('.n-switch[role="switch"]')) activatedSwitches.set(item, {
      at: latest.at, checked: item.getAttribute('aria-checked'),
    });
  }
  function switchFeedback(item) {
    const activation = activatedSwitches.get(item);
    if (!activation || performance.now() - activation.at > 1800 ||
        item.getAttribute('aria-checked') === activation.checked) return;
    activatedSwitches.delete(item);
    play(item.querySelector('.n-knob'), 'switch', [
      { scale: '1' }, { scale: '1.2 .84', offset: .42 }, { scale: '1' },
    ], 240, settle);
  }
  function press(event) {
    if (event.button !== 0 || !event.isPrimary || media.matches) return;
    release();
    pressed = getControl(event.target);
    if (!pressed) return;
    pointerId = event.pointerId;
    down(pressed);
  }
  const releasePointer = event => { if (event.pointerId === pointerId) release(); };
  const pressKey = event => {
    if (media.matches || event.repeat || ![' ', 'Enter'].includes(event.key)) return;
    const item = getControl(event.target);
    if (!item) return;
    release();
    pressed = item;
    down(item);
    remember(item);
  };
  function follow(event) {
    if (!desktop.matches || media.matches || event.pointerType !== 'mouse' || event.buttons) return;
    nextPoint = event;
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      const {target, clientX, clientY} = nextPoint;
      const candidate = target.closest?.('[data-motion-magnet],[data-motion-spotlight]');
      if (hover !== candidate) resetHover();
      if (!candidate?.isConnected) return;
      hover = candidate;
      const rect = hover.getBoundingClientRect();
      hover.style.setProperty('--mi-x', `${clientX - rect.left}px`);
      hover.style.setProperty('--mi-y', `${clientY - rect.top}px`);
      hover.style.setProperty('--mi-mx', `${Math.max(-5, Math.min(5, (clientX - rect.left - rect.width / 2) / 11))}px`);
      hover.style.setProperty('--mi-my', `${Math.max(-4, Math.min(4, (clientY - rect.top - rect.height / 2) / 7))}px`);
      hover.dataset.miHover = '';
    });
  }
  function resetHover() {
    if (!hover) return;
    delete hover.dataset.miHover;
    for (const property of ['--mi-x','--mi-y','--mi-mx','--mi-my']) hover.style.removeProperty(property);
    hover = null;
  }

  function track(group) {
    if (!group.isConnected || !group.matches(tablists)) return;
    queuedGroups.add(group);
    if (!groupFrame) groupFrame = requestAnimationFrame(() => {
      groupFrame = 0;
      for (const item of queuedGroups) updateTabs(item);
      queuedGroups.clear();
      for (const item of observedGroups) if (!item.isConnected) {
        resize.unobserve(item);
        observedGroups.delete(item);
      }
    });
  }
  const resize = new ResizeObserver(records => records.forEach(({ target }) => track(target)));

  function updateTabs(group) {
    if (!group.isConnected) return;
    const buttons = [...group.querySelectorAll('button, a[href], [role="tab"]')].filter(item => item.closest(tablists) === group);
    const active = buttons.filter(item => item.matches(selected));
    let state = tabs.get(group);
    if (active.length !== 1 || buttons.length < 2) {
      state?.marker.remove();
      tabs.delete(group);
      return;
    }
    if (!state || !group.contains(state.marker)) {
      const marker = document.createElement('span');
      marker.className = 'mi-tab-marker';
      marker.setAttribute('aria-hidden','true');
      group.dataset.miTabRoot = '';
      group.append(marker);
      state = { marker };
      tabs.set(group,state);
      resize.observe(group);
      observedGroups.add(group);
    }
    const [tab] = active;
    const bounds = group.getBoundingClientRect(), rect = tab.getBoundingClientRect();
    if (!rect.width || !rect.height) { state.marker.hidden = true; return; }
    const markerWidth = Math.max(2, rect.width - Math.min(24, rect.width / 3));
    const x = rect.left - bounds.left - group.clientLeft + group.scrollLeft + (rect.width - markerWidth) / 2;
    const y = rect.bottom - bounds.top - group.clientTop + group.scrollTop - 3;
    const changed = state.tab !== tab;
    const start = changed && state.tab && !state.marker.hidden && !media.matches
      ? state.marker.getBoundingClientRect() : null;
    state.marker.hidden = false;
    state.marker.style.width = markerWidth + 'px';
    state.marker.style.translate = x + 'px ' + y + 'px';
    if (start) {
      const left = start.left - bounds.left - group.clientLeft + group.scrollLeft;
      const top = start.top - bounds.top - group.clientTop + group.scrollTop;
      play(state.marker, 'tab', [
        { translate: `${left}px ${top}px`, width: start.width + 'px' },
        { translate: `${x}px ${y}px`, width: markerWidth + 'px' }
      ], 260);
      const next = buttons.indexOf(tab), prior = state.index;
      const panel = tab.ownerDocument.getElementById(tab.getAttribute('aria-controls'));
      if (panel && !panel.hidden && panel.getClientRects().length) {
        slideContent(panel, (next >= prior ? 1 : -1) * (getComputedStyle(group).direction === 'rtl' ? -1 : 1));
      }
    }
    state.index = buttons.indexOf(tab);
    state.tab = tab;
  }
  function grow(item) {
    if (media.matches || performance.now() - (latest?.at ?? -Infinity) > 480 ||
        item.closest('[data-motion="off"],[data-trade-import-overlay]')) return;
    if (item.matches('details')) {
      for (const child of item.children) if (!child.matches('summary')) {
        play(child, 'disclose', [{opacity:0, translate:'0 -6px', scale:'.98'}, {opacity:1, translate:'0 0', scale:'1'}], 250);
      }
    } else if (item.matches('dialog[data-motion-grow]')) {
      const old = latest.rect, rect = item.getBoundingClientRect();
      const limit = (n, max) => Math.max(-max, Math.min(max, n));
      const x = limit(old.left + (old.width - rect.width) / 2 - rect.left, 64);
      const y = limit(old.top + (old.height - rect.height) / 2 - rect.top, 64);
      play(item, 'dialog', [{opacity:.45, translate:`${x}px ${y}px`, scale:'.91'},
        {opacity:1, translate:'0 0', scale:'1'}], 315);
    }
  }

  function collect(item) {
    if (item.nodeType !== 1 || item.matches('.mi-tab-marker, .mi-count')) return;
    if (item.matches(tablists)) track(item);
    item.querySelectorAll(tablists).forEach(track);
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.target.matches('.mi-tab-marker, .mi-count')) continue;
      const group = record.target.closest(tablists);
      if (group) track(group);
      if (record.attributeName === 'open' && record.target.open) grow(record.target);
      if (record.attributeName === 'aria-checked') switchFeedback(record.target);
      for (const item of record.addedNodes) collect(item);
    }
  });
  observer.observe(root, { subtree:true, childList:true, attributes:true,
    attributeFilter:['aria-selected','aria-pressed','aria-current','aria-checked','open','hidden'] });
  collect(root);
  root.addEventListener('click', event => remember(getControl(event.target)), { capture:true, signal });
  root.addEventListener('pointerdown', press, { capture:true, signal });
  root.addEventListener('keydown', pressKey, { signal });
  root.addEventListener('pointermove', follow, { passive:true, signal });
  root.addEventListener('pointerout', event => {
    if (hover && (!(event.relatedTarget instanceof Node) || !hover.contains(event.relatedTarget))) resetHover();
  }, { passive:true, signal });
  addEventListener('pointerup', releasePointer, { capture:true, signal });
  addEventListener('pointercancel', releasePointer, { capture:true, signal });
  addEventListener('keyup', () => release(), { capture:true, signal });
  addEventListener('blur', () => { release(); resetHover(); }, { signal });
  root.addEventListener('focusout', event => release(event.target), { signal });
  media.addEventListener('change', () => {
    if (media.matches) {
      release();
      resetHover();
      for (const action of running) action.cancel();
      for (const end of counts.values()) end();
      for (const stop of glyphRuns) stop();
    }
  }, { signal });
  return () => {
    controller.abort();
    observer.disconnect();
    resize.disconnect();
    cancelAnimationFrame(hoverFrame);
    cancelAnimationFrame(groupFrame);
    release();
    resetHover();
  };
}

export function celebrateReaction(icon) {
  return play(icon, 'reaction', [
    { scale: '.86' }, { scale: '1.22 .92', offset: .48 }, { scale: '1' },
  ], 260);
}

export function revealLoadedContent(elements) {
  // No timer, focus move, or skeleton overlap. This only polishes a real handoff.
  for (const item of elements) {
    if (!item.hidden) play(item, 'loaded', [{ opacity: .76 }, { opacity: 1 }], 160, settle);
  }
}

export function slideContent(panel, direction) {
  const style = playing.get(panel)?.has('slide') ? getComputedStyle(panel) : null;
  play(panel, 'slide', [style ? {opacity:style.opacity, translate:style.translate} :
    {opacity:.53, translate:`${Math.sign(direction) * 12}px 0`}, {opacity:1, translate:'0 0'}], 225, settle);
}
