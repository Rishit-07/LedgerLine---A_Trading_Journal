import './tour-spotlight.css';

import { margin, placeSpotlight } from './tour-spotlight-layout.js';

export function visibleSpotlightTarget(root, selectors, fallback) {
  for (const selector of selectors) {
    for (const candidate of root.querySelectorAll(selector)) {
      if (!candidate.closest('[hidden], dialog:not([open])') && candidate.getClientRects().length
        && getComputedStyle(candidate).visibility === 'visible') return candidate;
    }
  }
  return fallback;
}

// Non-modal top layer: only the callout intercepts pointer events.
export function mountTourSpotlight(panel, onEscape) {
  const layer = document.createElement('div');
  layer.className = 'tour-spotlight';
  const ring = document.createElement('div');
  ring.className = 'tour-spotlight-ring';
  ring.setAttribute('aria-hidden', 'true');
  ring.hidden = true;
  panel.before(layer);
  layer.append(ring, panel);
  if (typeof layer.showPopover === 'function') {
    layer.setAttribute('popover', 'manual');
    try { layer.showPopover(); } catch { layer.removeAttribute('popover'); }
  }
  const events = new AbortController();
  let target = null, resolveTarget = () => null, frame = 0, closed = false, needsReveal = false;
  const disallowed = () => document.querySelector('dialog[open], body > .ll-pg');
  const observer = new ResizeObserver(schedule);
  observer.observe(panel);
  observer.observe(layer.closest('main') ?? document.body);
  void document.fonts?.ready.then(schedule);
  const dom = new MutationObserver(schedule);
  dom.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'hidden'] });
  function schedule() {
    if (!frame && !closed) frame = requestAnimationFrame(update);
  }
  function update() {
    frame = 0;
    if (!layer.isConnected) { destroy(); return; }
    if (disallowed()) return;
    watchTarget(resolveTarget());
    const v = window.visualViewport;
    const viewport = { left: v?.offsetLeft ?? 0, top: v?.offsetTop ?? 0,
      width: v?.width ?? document.documentElement.clientWidth, height: v?.height ?? innerHeight };
    if (needsReveal) {
      needsReveal = false;
      const rect = target?.getBoundingClientRect();
      if (rect && (rect.top < viewport.top + margin || rect.bottom > viewport.top + viewport.height - margin)) {
        target.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
      }
    }
    const panelWidth = Math.max(1, Math.min(360, viewport.width - margin * 2));
    const maxHeight = Math.max(1, viewport.height - margin * 2);
    // Measure the unclipped content even if the last placement reduced the available height.
    panel.style.width = panelWidth + 'px';
    const desiredHeight = Math.min(maxHeight, panel.scrollHeight + panel.offsetHeight - panel.clientHeight);
    const rect = target?.isConnected && target.getClientRects().length ? target.getBoundingClientRect() : null;
    const placed = placeSpotlight(rect, viewport, { width: panelWidth, height: desiredHeight }, viewport.width < 720);
    panel.style.maxHeight = (placed.maxHeight ?? maxHeight) + 'px';
    panel.style.left = placed.x + 'px';
    panel.style.top = placed.y + 'px';
    const hole = placed.hole;
    if (ring.hidden === Boolean(hole)) ring.hidden = !hole;
    if (hole) {
      ring.style.left = hole.left + 'px'; ring.style.top = hole.top + 'px';
      ring.style.width = (hole.right - hole.left) + 'px'; ring.style.height = (hole.bottom - hole.top) + 'px';
    }
    layer.dataset.ready = 'true';
  }
  function watchTarget(next) {
    if (next === target) return;
    if (target) observer.unobserve(target);
    target = next;
    if (target) observer.observe(target);
  }
  function step(next) {
    resolveTarget = typeof next === 'function' ? next : () => next;
    needsReveal = true;
    schedule();
  }
  function destroy() {
    if (closed) return;
    closed = true;
    events.abort(); observer.disconnect(); dom.disconnect();
    cancelAnimationFrame(frame);
    layer.remove();
  }
  const opts = { passive: true, signal: events.signal };
  window.addEventListener('scroll', schedule, { ...opts, capture: true });
  window.addEventListener('resize', schedule, opts);
  window.visualViewport?.addEventListener('resize', schedule, opts);
  window.visualViewport?.addEventListener('scroll', schedule, opts);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !disallowed()) {
      event.preventDefault();
      onEscape(panel.contains(document.activeElement));
    }
  }, { signal: events.signal });
  schedule();
  return { step, destroy };
}
