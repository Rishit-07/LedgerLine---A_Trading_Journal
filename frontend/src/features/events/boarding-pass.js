import { playUiSound } from '../../ui-sounds.js';
import { HAPTIC_PATTERNS, playHaptic } from '../../haptics.js';
import QRCode from 'qrcode';
import { h, icon, iconButton, say, fullWhen, timeOf, eventLink } from './ui.js';
import { whereLine } from './parts.js';

// These pulses track the perforation reveal (360ms), ending in a soft snap.
export const TICKET_RIP_PULSE = HAPTIC_PATTERNS.tear;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export const pulseTicketRip = (device, storage) => playHaptic('tear', { device, storage });

async function drawQr(qr, text) {
  try {
    const svg = await QRCode.toString(text, { type: 'svg', margin: 4, errorCorrectionLevel: 'M' });
    qr.append(document.importNode(new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement, true));
  } catch {
    qr.textContent = 'Use the ticket code below.';
  }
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

export function buildBoardingPass({ event, ticket, viewer, onContinue, onAccepted }) {
  let accepted = false, disposed = false;
  const animations = [];
  const badge = h('span', { class: 'ev-pass-badge' }, 'Confirmed');
  const toolbar = h('div', { class: 'ev-pass-toolbar' }, h('h2', { text: 'My ticket' }), badge,
    iconButton('share', 'Share event link', () => shareEvent(event)));
  const when = fullWhen(event);
  const head = h('div', { class: 'ev-pass-head' }, h('span', { class: 'ev-pass-brand', text: 'LEDGERLINE EVENTS' }),
    h('strong', { class: 'ev-pass-title', text: event.title }),
    h('span', { class: 'ev-pass-location' }, icon('cal', 15), when.date + ' · ' + timeOf(event.startsAt)),
    h('span', { class: 'ev-pass-location' }, icon(event.format === 'online' ? 'video' : 'pin', 15), event.format === 'online' ? 'Online' : whereLine(event)));
  const qr = h('div', { 'data-qr': '', role: 'img', 'aria-label': 'Ticket QR code' });
  const perforation = h('span', { class: 'ev-pass-rip', 'aria-hidden': 'true' });
  const stub = h('div', { class: 'ev-pass-stub' }, perforation, h('strong', { text: 'Show this at check-in' }), qr,
    h('span', { class: 'ev-code', text: ticket.code }));
  const paper = h('div', { class: 'ev-pass-paper' }, head, stub);
  const status = h('div', { class: 'ev-pass-status', role: 'status', 'aria-live': 'polite' });
  const next = h('button', { type: 'button', class: 'btn btn-primary ev-pass-continue', 'data-no-icon': '', hidden: true, onclick: onContinue },
    'Continue', icon('forward', 17));
  const el = h('section', { class: 'ev-pass', 'aria-label': 'Boarding pass' }, toolbar,
    h('div', { class: 'ev-pass-stage' }, paper), status, next);

  function finish(at, animate = false) {
    if (disposed) return;
    stub.remove();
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
    qr.classList.add('is-used');
    try {
      await motion(paper, [{ transform: 'none' }, { transform: 'translateY(-13px)' }], { duration: 330, fill: 'forwards' });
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
          { transform: 'translate(12px, 28px) rotate(6deg)', opacity: .85, offset: .42 },
          { transform: 'translate(36px, 135px) rotate(16deg)', opacity: 0 },
        ], { duration: 440, easing: 'cubic-bezier(.45,0,.82,.4)', fill: 'forwards' }),
        motion(paper, [{ transform: 'translateY(-13px)' }, { transform: 'none' }], { duration: 440, fill: 'forwards' }),
      ]);
      finish(at, !document.hidden && !reducedMotion());
    } catch { finish(at); }
  }

  if (viewer.status === 'checked_in') void accept(viewer.checkedInAt, false);
  else void drawQr(qr, ticket.url);
  return { el, accept, dispose() { disposed = true; for (const a of animations) a.cancel(); } };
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
