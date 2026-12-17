const DURATION = 5200;
const MAX_VISIBLE = 3;
const entries = [];
let stack, announcer, pointing = false, focusBefore;

function makeIcon(path, className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const stroke = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  stroke.setAttribute('d', path);
  stroke.setAttribute('pathLength', '1');
  svg.append(stroke);
  return svg;
}

function init() {
  if (stack) return;
  stack = document.createElement('section');
  stack.className = 'notif-toast-stack';
  stack.setAttribute('aria-label', 'Messages');
  announcer = document.createElement('div');
  announcer.className = 'notif-toast-announcer';
  announcer.setAttribute('role', 'log');
  announcer.setAttribute('aria-live', 'polite');
  announcer.setAttribute('aria-relevant', 'additions');
  announcer.setAttribute('aria-label', 'Status messages');
  stack.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') { pointing = true; syncTimers(); }
  });
  stack.addEventListener('pointerleave', () => { pointing = false; syncTimers(); });
  stack.addEventListener('focusin', (event) => {
    if (event.relatedTarget && !stack.contains(event.relatedTarget)) focusBefore = event.relatedTarget;
    syncTimers();
  });
  stack.addEventListener('focusout', () => queueMicrotask(syncTimers));
  document.body.append(stack, announcer);
}

function stop(entry) {
  if (entry.timer === undefined) return;
  clearTimeout(entry.timer);
  entry.timer = undefined;
  entry.remaining = Math.max(0, entry.remaining - (performance.now() - entry.started));
}

function syncTimers() {
  const paused = pointing || stack.contains(document.activeElement);
  for (const entry of entries) {
    if (paused) stop(entry);
    else if (entry.timer === undefined) {
      entry.started = performance.now();
      entry.timer = setTimeout(() => dismiss(entry), entry.remaining);
    }
  }
}

function paintDepth() {
  for (const [i, entry] of entries.entries()) entry.element.style.setProperty('--toast-depth', entries.length - i - 1);
  stack.hidden = !entries.length;
  if (!entries.length) pointing = false;
}

function dismiss(entry) {
  const index = entries.indexOf(entry);
  if (index < 0) return;
  const hadFocus = entry.element.contains(document.activeElement);
  stop(entry);
  entries.splice(index, 1);
  entry.element.remove();
  entry.announcement.remove();
  paintDepth();
  if (hadFocus) {
    const next = entries[Math.min(index, entries.length - 1)]?.close ?? focusBefore;
    if (next?.isConnected) next.focus({ preventScroll: true });
  }
  syncTimers();
}

/** A bounded stack of independent statuses. Only explicitly successful operations get a check. */
export function toast(text, { success = false } = {}) {
  if (!text) return;
  init();
  const element = document.createElement('div');
  const message = document.createElement('span');
  const close = document.createElement('button');
  const announcement = document.createElement('div');
  element.className = 'n-out notif-toast';
  element.dataset.notifToast = '';
  message.className = 'notif-toast-message';
  message.textContent = announcement.textContent = String(text);
  close.type = 'button';
  close.className = 'btn btn-ghost notif-toast-close';
  close.dataset.noIcon = '';
  close.setAttribute('aria-label', 'Dismiss message');
  close.append(makeIcon('M6 6l12 12M18 6 6 18'));
  if (success) {
    const icon = makeIcon('m8 12 3 3 5-6', 'notif-toast-check');
    const ring = document.createElementNS(icon.namespaceURI, 'circle');
    for (const [key, value] of Object.entries({ cx: 12, cy: 12, r: 10, pathLength: 1 })) ring.setAttribute(key, value);
    icon.prepend(ring);
    element.append(icon);
  }
  element.append(message, close);
  const entry = { element, close, announcement, remaining: DURATION };
  close.addEventListener('click', () => dismiss(entry));
  entries.push(entry);
  stack.append(element);
  paintDepth();
  if (entries.length > MAX_VISIBLE) dismiss(entries.find((item) => !item.element.contains(document.activeElement)));
  syncTimers();
  // Let the empty live region reach the accessibility tree before its first addition.
  setTimeout(() => { if (entries.includes(entry)) announcer.append(announcement); }, 0);
}
