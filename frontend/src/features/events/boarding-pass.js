import { playUiSound } from '../../ui-sounds.js';
import { HAPTIC_PATTERNS, playHaptic } from '../../haptics.js';
import QRCode from 'qrcode';
import { h, icon, iconButton, say, fullWhen, timeOf, eventLink, COVERS, coverStyle } from './ui.js';
import { whereLine } from './parts.js';

// These pulses track the perforation reveal (360ms), ending in a soft snap.
export const TICKET_RIP_PULSE = HAPTIC_PATTERNS.tear;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const pulseTicketRip = (device, storage) => playHaptic('tear', { device, storage });

const recentWindow = 5 * 60_000;
const checkInHistoryKey = 'ledgerline:ticket-confirmations';
function claimCheckIn(viewer, at, now = Date.now()) {
  const stamp = Date.parse(at);
  if (!viewer.registrationId || !Number.isFinite(stamp) || stamp > now + 30_000 || now - stamp > recentWindow) return false;
  try {
    const history = JSON.parse(localStorage.getItem(checkInHistoryKey) || '[]');
    const entries = Array.isArray(history) ? history.filter(row => Array.isArray(row) && row[1] >= now - recentWindow).slice(-19) : [];
    if (entries.some(([id, time]) => id === viewer.registrationId && time === stamp)) return false;
    localStorage.setItem(checkInHistoryKey, JSON.stringify([...entries, [viewer.registrationId, stamp]]));
    return true;
  } catch { return false; } // Without storage, only an observed live transition animates.
}

async function drawQr(text) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  function render(level, branded) {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: level });
    const n = modules.size, unit = Math.max(6, Math.floor(512 / (n + 8)));
    canvas.width = canvas.height = (n + 8) * unit;
    const origin = unit * 4, start = Math.floor(n / 2) - 2;
    const corners = [[0, 0], [n - 7, 0], [0, n - 7]];
    context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#10182d';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (branded && (corners.some(([cx, cy]) => x >= cx && x < cx + 7 && y >= cy && y < cy + 7)
        || x >= start && x < start + 5 && y >= start && y < start + 5)) continue;
      if (modules.get(y, x)) context.fillRect(origin + x * unit, origin + y * unit, unit, unit);
    }
    if (branded) {
      function round(x, y, size, radius, color) {
        context.fillStyle = color; context.beginPath(); context.roundRect(origin + x * unit, origin + y * unit, size * unit, size * unit, radius * unit); context.fill();
      }
      for (const [x, y] of corners) {
        round(x, y, 7, .95, '#10182d'); round(x + 1, y + 1, 5, .65, '#fff'); round(x + 2, y + 2, 3, .43, '#10182d');
      }
      round(start + .5, start + .5, 4, .65, '#333ca4');
      context.fillStyle = '#fff';
      context.fillRect(origin + (start + 1.55) * unit, origin + (start + 1.45) * unit, .62 * unit, 2.1 * unit);
      context.fillRect(origin + (start + 1.55) * unit, origin + (start + 2.94) * unit, 1.78 * unit, .61 * unit);
    }
  }
  // Keep the check-in payload unchanged. Fall back to plain modules if the
  // branded image does not decode, or if the optional decoder cannot load.
  try {
    render('H', true);
    const { default: decode } = await import('jsqr');
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    if (decode(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'dontInvert' })?.data === text) return canvas;
  } catch {}
  render('M', false);
  return canvas;
}

function tintFromCover(frame, image) {
  try {
    const sample = document.createElement('canvas'); sample.width = sample.height = 12;
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 12, 12);
    const { data } = ctx.getImageData(0, 0, 12, 12);
    let r = 0, g = 0, b = 0, total = 0;
    for (let i = 0; i < data.length; i += 4) {
      const c = [data[i], data[i + 1], data[i + 2]];
      const weight = Math.max(...c) - Math.min(...c);
      r += c[0] * weight; g += c[1] * weight; b += c[2] * weight; total += weight;
    }
    if (total > 800) frame.style.setProperty('--ev-flip-tint', `rgb(${Math.round(r / total)} ${Math.round(g / total)} ${Math.round(b / total)})`);
  } catch {}
}

async function shareEvent(event) {
  const url = eventLink(event.slug);
  try {
    if (navigator.share) await navigator.share({ title: event.title, url });
    else { await navigator.clipboard.writeText(url); say('Event link copied.'); }
  } catch (error) {
    if (error.name !== 'AbortError') say('Couldn’t share the event link. Copy it from the address bar.');
  }
}

export function buildBoardingPass({ event, ticket, viewer, onContinue, onAccepted, loadCover }) {
  let accepted = false, disposed = false, initialFrame;
  const animations = [];
  const badge = h('span', { class: 'ev-pass-badge' }, 'Confirmed');
  const toolbar = h('div', { class: 'ev-pass-toolbar' }, h('h2', { text: 'My ticket' }), badge,
    iconButton('share', 'Share event link', () => shareEvent(event)));
  const when = fullWhen(event);
  const art = h('div', { class: 'ev-flip-art', style: coverStyle(event.cover), 'aria-hidden': 'true' },
    h('span', { text: 'LedgerLine Events' }));
  const ticketTitle = h('strong', { class: 'ev-flip-title', text: event.title });
  const fact = (label, value) => h('div', {}, h('dt', { text: label }), h('dd', { text: value }));
  const perforation = h('span', { class: 'ev-pass-rip', 'aria-hidden': 'true' });
  const shortCode = h('span', { text: ticket.code });
  const stub = h('div', { class: 'ev-flip-stub' }, perforation,
    h('span', { text: 'General admission' }), shortCode);
  const front = h('div', { class: 'ev-flip-face ev-flip-front' }, art,
    h('div', { class: 'ev-flip-detail' }, h('span', { class: 'ev-flip-kicker', text: 'Your event pass' }),
      ticketTitle,
      h('dl', {}, fact('Date', when.date), fact('Doors', timeOf(event.startsAt)),
        fact('Venue', event.format === 'online' ? 'Online' : whereLine(event)))), stub);
  const qr = h('div', { 'data-qr': '', role: 'img', 'aria-label': 'Ticket QR code' });
  const back = h('div', { class: 'ev-flip-face ev-flip-back', 'aria-hidden': 'true', inert: true },
    h('span', { class: 'ev-flip-kicker', text: 'Entry pass' }),
    h('strong', { class: 'ev-flip-title', text: 'Scan at the door' }), qr,
    h('span', { class: 'ev-flip-kicker', text: 'Show this QR only at check-in' }),
    h('div', { class: 'ev-flip-back-caption' }, h('strong', { text: event.title }), h('span', { text: ticket.code })));
  const paper = h('div', { class: 'ev-flip-paper' }, front, back);
  const status = h('div', { class: 'ev-pass-status', role: 'status', 'aria-live': 'polite' });
  const next = h('button', { type: 'button', class: 'btn btn-primary ev-pass-continue', 'data-no-icon': '', hidden: true, onclick: onContinue },
    'Continue', icon('forward', 17));
  let revealed = false, canvas, drag, suppressClick = false;
  function reveal(show) {
    if (accepted && show) return;
    revealed = show;
    paper.classList.toggle('is-flipped', show);
    back.inert = !show; front.inert = show;
    back.setAttribute('aria-hidden', String(!show)); front.setAttribute('aria-hidden', String(show));
    slide.setAttribute('aria-expanded', String(show));
    const controls = [
      h('span', { class: 'ev-flip-grip' }, icon(show ? 'back' : 'scan', 18)),
      h('span', { text: show ? 'Show ticket details' : 'Slide to show QR' }),
    ];
    if (!show) controls.push(h('span', { class: 'ev-flip-arrows', 'aria-hidden': 'true', text: '›››' }));
    slide.replaceChildren(...controls);
  }
  const download = iconButton('download', 'Download ticket QR', () => {
    if (!canvas || accepted || disposed) return;
    canvas.toBlob((blob) => {
      if (!blob || accepted || disposed) return;
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: 'LedgerLine-ticket-' + event.slug + '.png' });
      document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
  }, { disabled: true, class: 'ev-flip-download' });
  const slide = h('button', { type: 'button', class: 'ev-flip-slider', 'data-no-icon': '', 'aria-controls': 'ev-ticket-qr', onclick: () => {
    if (!suppressClick) reveal(!revealed);
    suppressClick = false;
  } });
  back.id = 'ev-ticket-qr';
  const actions = h('div', { class: 'ev-flip-actions' }, download, slide);
  const frame = h('div', { class: 'ev-flip-frame' }, paper, actions);
  const el = h('section', { class: 'ev-pass', 'aria-label': 'Boarding pass' }, toolbar, frame, status, next);
  frame.style.setProperty('--ev-flip-tint', (COVERS[event.cover] ?? COVERS.minimal)[1]);
  art.addEventListener('load', (e) => { if (e.target instanceof HTMLImageElement) tintFromCover(frame, e.target); }, true);
  if (loadCover) queueMicrotask(() => { if (!disposed) loadCover(art); });
  reveal(false);
  slide.addEventListener('pointerdown', (e) => {
    if (revealed || e.button !== 0 || !e.isPrimary) return;
    drag = { id: e.pointerId, x: e.clientX };
    slide.setPointerCapture(e.pointerId);
  });
  slide.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    slide.style.setProperty('--ev-flip-drag', Math.max(0, Math.min(slide.clientWidth - 48, e.clientX - drag.x)) + 'px');
  });
  function release(e) {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    drag = null; slide.style.removeProperty('--ev-flip-drag');
    if (e.type === 'pointerup' && Math.abs(dx) > 10) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 0);
      if (dx >= slide.clientWidth * .34) reveal(true);
    }
  }
  slide.addEventListener('pointerup', release);
  slide.addEventListener('pointercancel', release);
  slide.addEventListener('lostpointercapture', release);

  function finish(at, animate = false) {
    if (disposed) return;
    stub.remove();
    front.style.removeProperty('--ev-rip-stub');
    paper.classList.remove('is-checking-in');
    for (const a of animations.splice(0)) a.cancel();
    paper.classList.add('is-accepted');
    const mark = icon('check', 20);
    const msg = at && Number.isFinite(Date.parse(at)) ? 'Checked in at ' + timeOf(at) : 'Your ticket has been used.';
    status.replaceChildren(h('div', { class: 'ev-pass-receipt' }, mark,
      h('div', {}, h('strong', { text: 'Entry accepted' }), h('p', { text: msg }))));
    next.hidden = false;
    if (animate) {
      motion(status, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 220 }).catch(() => {});
      motion(mark.querySelector('path'), [{ strokeDashoffset: 25 }, { strokeDashoffset: 0 }], { duration: 280 }).catch(() => {});
    }
  }

  function motion(node, frames, options) {
    const a = node.animate(frames, { easing: 'ease-out', ...options });
    animations.push(a);
    return a.finished;
  }

  async function accept(at, animate = true) {
    if (disposed || accepted) return;
    accepted = true;
    front.style.setProperty('--ev-rip-stub', stub.offsetHeight + 'px');
    paper.classList.add('is-checking-in');
    shortCode.textContent = 'Used';
    reveal(false);
    actions.remove(); back.remove(); canvas = null;
    badge.replaceChildren(icon('check', 14), 'Checked in');
    badge.classList.add('is-checked');
    if (animate) onAccepted?.();
    if (!animate || reducedMotion() || document.hidden || !paper.animate) {
      if (animate && el.isConnected) void playUiSound('success');
      finish(at); return;
    }
    // The already-used QR is never presented as a valid code during the effect.
    stub.setAttribute('aria-hidden', 'true');
    stub.inert = true;

    try {
      await motion(paper, [{ transform: 'none' }, { transform: 'translateY(-19px)' }], { duration: 330, fill: 'forwards' });
      if (disposed) return;
      if (!document.hidden && !reducedMotion() && el.isConnected) {
        pulseTicketRip();
        void playUiSound('ticket');
      }
      await Promise.all([
        motion(perforation, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 360, easing: 'steps(5, end)', fill: 'forwards' }),
        motion(stub, [{ transform: 'none' }, { transform: 'rotate(2.5deg)' }], { duration: 360, easing: 'steps(5, end)', fill: 'forwards' }),
      ]);
      if (disposed) return;
      await Promise.all([
        motion(stub, [
          { transform: 'rotate(2.5deg)', opacity: 1 },
          { transform: 'translate(12px, 28px) rotate(6deg)', opacity: 1, offset: .42 },
          { transform: 'translate(36px, 135px) rotate(16deg)', opacity: 0 },
        ], { duration: 440, easing: 'cubic-bezier(.45,0,.82,.4)', fill: 'forwards' }),
        motion(paper, [{ transform: 'translateY(-19px)' }, { transform: 'none' }], { duration: 440, fill: 'forwards' }),
      ]);
      finish(at, !document.hidden && !reducedMotion());
    } catch { finish(at); }
  }

  if (viewer.status === 'checked_in' || ticket.used) {
    const replay = viewer.status === 'checked_in' && event.status === 'live'
      && event.format === 'in_person' && Date.now() <= Date.parse(event.endsAt) + 2 * 3600_000
      && claimCheckIn(viewer, viewer.checkedInAt);
    // Retire access to the scanner immediately; only the already-used paper animates.
    actions.remove(); back.remove(); shortCode.textContent = 'Used';
    if (replay && !reducedMotion() && !document.hidden) {
      badge.replaceChildren(icon('check', 14), 'Checked in');
      badge.classList.add('is-checked');
      initialFrame = requestAnimationFrame(() => void accept(viewer.checkedInAt));
    } else void accept(viewer.checkedInAt, false);
  }
  else void drawQr(ticket.url).then((image) => {
    if (disposed || accepted) return;
    canvas = image; qr.append(image); download.disabled = false;
  }).catch(() => { if (!disposed && !accepted) qr.textContent = 'Use the ticket code below.'; });
  return { el, accept(at) { claimCheckIn(viewer, at); return accept(at); },
    dispose() { disposed = true; if (initialFrame !== undefined) cancelAnimationFrame(initialFrame); for (const a of animations) a.cancel(); } };
}

// Poll only the visible pass, not the whole event or its guests. A newly confirmed
// check-in is animated once; a historical one renders already checked in.
export function watchTicket({ request, slug, viewer, expiresAt, onConfirmed, onChanged }) {
  let stopped = false, running = false, timer, failures = 0, current = viewer.status;
  const eligible = () => !stopped && !document.hidden && Date.now() <= expiresAt;
  const endpoint = '/api/events?' + new URLSearchParams({ slug, myTicketStatus: '1' });
  function schedule() {
    if (eligible()) timer = setTimeout(check, failures ? Math.min(30000, 2400 * 2 ** failures) : current === 'going' ? 1900 : 8000);
  }
  async function check() {
    clearTimeout(timer);
    if (running || !eligible()) return;
    running = true;
    try {
      const fresh = await request(endpoint, 'GET');
      if (!eligible() || !fresh.eventStatus) return;
      failures = 0;
      if (fresh.eventStatus !== 'live' || fresh.registrationId !== viewer.registrationId ||
          (fresh.status !== current && !(current === 'going' && fresh.status === 'checked_in'))) {
        await onChanged();
      } else if (current === 'going' && fresh.status === 'checked_in') {
        current = fresh.status;
        onConfirmed(fresh.checkedInAt);
      }
    } catch (error) {
      if (eligible() && error?.status === 404) {
        try { await onChanged(); } catch { failures++; }
      } else failures++;
    } finally {
      running = false;
      schedule();
    }
  }
  const visibility = () => { if (document.hidden) clearTimeout(timer); else void check(); };
  document.addEventListener('visibilitychange', visibility);
  void check();
  return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', visibility); };
}
