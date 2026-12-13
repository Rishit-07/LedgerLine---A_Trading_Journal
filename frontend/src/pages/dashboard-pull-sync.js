import './dashboard-pull-sync.css';

const dragThreshold = 100;
const settleHeight = 116;
const maxHeight = 138;
const labels = {
  pull: ['Pull to sync', 'Drag down to check for updates', '↓'],
  armed: ['Release to sync', 'Let go to check for updates', '↑'],
  loading: ['Syncing journal', 'Checking your latest dashboard data', ''],
  done: ['Up to date', 'Journal data refreshed', '✓'],
  error: ['Couldn’t sync', 'Your data is still here. Pull to try again.', '!'],
};
const interactive = 'a, button, input, select, textarea, label, summary, [contenteditable], [role="button"], [role="slider"], [draggable="true"], [data-no-pull-sync]';

export function bindDashboardPullSync(page, { refresh, signal }) {
  const content = page.querySelector('.dash-pane > .dash-content');
  if (!content || typeof refresh !== 'function' || signal?.aborted) return;
  const media = matchMedia('(max-width: 760px)');
  const lifecycle = new AbortController();
  const options = { signal: lifecycle.signal };
  const tape = document.createElement('div');
  tape.className = 'dash-pull-sync';
  tape.setAttribute('aria-hidden', 'true');
  tape.innerHTML = '<div class="dash-pull-sync-slot"><div></div></div><div class="dash-pull-sync-paper"><div class="dash-pull-sync-kicker">LedgerLine / Journal sync</div><div class="dash-pull-sync-title"><strong></strong><span></span></div><p></p></div>';
  const title = tape.querySelector('strong');
  const detail = tape.querySelector('p');
  const mark = tape.querySelector('.dash-pull-sync-title span');
  const live = document.createElement('span');
  live.className = 'dash-pull-sync-announcement';
  live.setAttribute('role', 'status');
  content.prepend(tape, live);

  let gesture, phase = '', raf = 0, closeTimer = 0, busy = false, height = 0;
  function set(next, size, progress = 0) {
    height = size;
    tape.style.setProperty('--pull-height', size + 'px');
    tape.style.setProperty('--pull-progress', progress);
    if (next === phase) return;
    phase = next;
    tape.dataset.phase = next;
    const [label, note, icon] = labels[next] ?? ['', '', ''];
    title.textContent = label;
    detail.textContent = note;
    mark.textContent = icon;
  }
  function close() {
    clearTimeout(closeTimer);
    gesture = undefined;
    cancelAnimationFrame(raf);
    raf = 0;
    set('', 0);
  }
  function blocked(target) {
    if (!(target instanceof Element) || target.closest(interactive)) return true;
    if (page.matches('[data-menu-open]') || page.querySelector('dialog[open], [aria-modal="true"]:not([hidden])')) return true;
    for (let el = target; el && el !== content; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
    }
    return false;
  }
  function start(event) {
    if (event.touches.length !== 1) { if (gesture) close(); return; }
    if (height || busy || !media.matches || content.scrollTop > 1 || blocked(event.target)) return;
    const { clientX: x, clientY: y, identifier: id } = event.touches[0];
    gesture = { x, y, id, dy: 0 };
  }
  function move(event) {
    if (!gesture) return;
    const touch = event.touches[0];
    if (event.touches.length !== 1 || touch.identifier !== gesture.id) { close(); return; }
    const dy = touch.clientY - gesture.y;
    const dx = Math.abs(touch.clientX - gesture.x);
    if (dy < -3 || content.scrollTop > 1 || (!gesture.claimed && dx > 9 && dx >= dy)) { close(); return; }
    if (!gesture.claimed && dy < 8) return;
    if (!event.cancelable) { close(); return; }
    event.preventDefault();
    gesture.claimed = true;
    gesture.dy = Math.max(0, dy);
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!gesture) return;
      const distance = gesture.dy;
      set(distance >= dragThreshold ? 'armed' : 'pull',
        Math.min(maxHeight, distance <= dragThreshold ? distance * 1.05 : 105 + (distance - dragThreshold) * .28),
        Math.min(1, distance / dragThreshold));
    });
  }
  async function end(event) {
    if (!gesture || !Array.from(event.changedTouches).some(t => t.identifier === gesture.id)) return;
    const armed = gesture.claimed && gesture.dy >= dragThreshold;
    gesture = undefined;
    cancelAnimationFrame(raf);
    raf = 0;
    if (!armed) { close(); return; }
    busy = true;
    set('loading', settleHeight);
    live.textContent = 'Syncing journal.';
    let ok = false;
    try { await refresh(); ok = true; }
    catch { /* Keep the existing dashboard if the request fails. */ }
    finally { busy = false; }
    if (lifecycle.signal.aborted || !page.isConnected || !media.matches) return;
    set(ok ? 'done' : 'error', settleHeight, 1);
    live.textContent = ok ? 'Journal is up to date.' : 'Journal could not sync. Pull again to retry.';
    closeTimer = setTimeout(() => { close(); live.textContent = ''; }, ok ? 850 : 2400);
  }
  content.addEventListener('touchstart', start, { ...options, passive: true });
  content.addEventListener('touchmove', move, { ...options, passive: false });
  content.addEventListener('touchend', end, options);
  content.addEventListener('touchcancel', () => { if (gesture) close(); }, options);
  media.addEventListener('change', close, options);
  signal?.addEventListener('abort', () => { lifecycle.abort(); close(); tape.remove(); live.remove(); }, { ...options, once: true });
}
