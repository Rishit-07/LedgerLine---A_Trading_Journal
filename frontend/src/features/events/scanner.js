import { playHaptic } from '../../haptics.js';
/* The door: scan a ticket QR with the camera, or type the code. One result at a time, big and plain. */
import { h, icon } from './ui.js';

const TEXT = {
  ready: ['Ready to check in', 'scan'],
  checking: ['Checking ticket…', 'clock'],
  valid: ['Checked in', 'check'],
  used: ['Already checked in', 'clock'],
  none: ['Not on the list', 'x'],
  invalid: ['Code not recognized', 'x'],
  error: ['Could not check the ticket', 'x'],
};

function checkedAt(at) {
  if (!at) return null;
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return null;
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
  const day = date.toDateString() === new Date().toDateString() ? 'Today' :
    new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
  return h('time', { datetime: date.toISOString(), text: day + ' at ' + time });
}

export function parseTicket(text) {
  const t = String(text ?? '').trim();
  const url = /\/e\/[^/\s]+\/t\/([A-Za-z0-9_-]{22})(?:[/?#]|$)/.exec(t);
  if (url) return { token: url[1] };
  if (/^[A-Za-z0-9_-]{22}$/.test(t)) return { token: t };
  if (/^(LL-?)?[0-9A-Za-z]{6}$/i.test(t)) return { code: t };
  return null;
}

export function buildScanner(box, { request, slug, onCheckedIn }) {
  let stream, timer, detector, busy = false, last = { text: '', at: 0 }, jsqr, alive = true, count = 0;
  const video = h('video', { playsinline: true, muted: true, 'aria-label': 'Camera view', hidden: true });
  const hint = h('p', { class: 'ev-note', role: 'status', text: 'Start the camera to scan, or enter a ticket code below.' });
  const camera = h('span', { class: 'ev-scan-camera', text: 'Camera on', hidden: true });
  const stop = h('button', { type: 'button', class: 'btn btn-secondary ev-scan-stop', 'data-no-icon': '', 'aria-label': 'Stop camera', title: 'Stop camera', hidden: true, onclick: () => close(true) }, icon('x', 18));
  const start = h('button', { type: 'button', class: 'btn btn-primary', 'data-no-icon': '', onclick: () => open() }, icon('scan', 18), 'Start camera');
  const idle = h('div', { class: 'ev-scan-idle' }, start, hint);
  const frame = h('span', { class: 'ev-frame', 'aria-hidden': 'true', hidden: true }, ...Array.from({ length: 4 }, () => h('i')));
  const stage = h('div', { class: 'ev-video' }, video, idle, frame, camera, stop);
  const out = h('div', { class: 'ev-scan-output', role: 'status', 'aria-atomic': 'true' });
  const tally = h('p', { class: 'ev-mono ev-scan-tally', text: '0 checked in on this device' });
  const input = h('input', { name: 'code', placeholder: 'LL-ABC123', autocomplete: 'off', autocapitalize: 'characters', maxlength: 24 });
  const manual = h('form', { class: 'ev-scan-manual', onsubmit: (ev) => {
    ev.preventDefault();
    if (busy) return;
    const p = parseTicket(input.value);
    if (!p) return show('invalid', { detail: 'Enter the code printed below the ticket QR.' });
    input.value = '';
    check(p);
  } },
    h('label', { class: 'ev-f' }, h('span', { text: 'Ticket code' }), h('span', { class: 'n-in' }, input)),
    h('button', { type: 'submit', class: 'btn btn-secondary' }, 'Check code'));

  function show(kind, { name, at, detail } = {}) {
    const [label, ic] = TEXT[kind];
    const time = checkedAt(at);
    const meta = name || time ? h('div', { class: 'ev-scan-meta' },
      name && h('span', { text: name }), time && name && h('span', { 'aria-hidden': 'true', text: '·' }), time) : null;
    out.dataset.state = kind;
    const card = h('div', { class: 'ev-result ' + kind },
      h('span', { 'data-mark': '' }, icon(ic, 24)),
      h('div', { class: 'ev-scan-result-copy' }, h('b', { text: label }), meta, detail && h('p', { text: detail })));
    out.replaceChildren(card);
  }
  async function check(p) {
    if (busy) return;
    busy = true;
    show('checking', { detail: 'Waiting for the check-in result.' });
    try {
      const r = await request('/api/events', 'POST', { action: 'scan', slug, ...p });
      if (!alive) return;
      const kind = r.result === 'valid' ? 'valid' : r.result === 'used' ? 'used' : 'none';
      show(kind, { name: r.name, at: r.at, detail: kind === 'none' ? 'Make sure this ticket is for this event.' : null });
      if (kind === 'valid') { count++; tally.textContent = count + ' checked in on this device'; onCheckedIn?.(); }
      playHaptic(kind === 'valid' ? 'scan' : 'scanWarning');
    } catch (error) {
      if (alive) show('error', { detail: error?.message || 'Try again or enter the ticket code.' });
    } finally { setTimeout(() => { busy = false; }, 1400); }
  }

  async function read() {
    if (!alive || busy || video.readyState < 2) return;
    let text = '';
    try {
      if (detector) text = (await detector.detect(video))[0]?.rawValue ?? '';
      else {
        const c = read.c ??= document.createElement('canvas'), w = 480, ratio = video.videoHeight / video.videoWidth || 1;
        c.width = w; c.height = Math.round(w * ratio);
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, c.width, c.height);
        text = jsqr(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data ?? '';
      }
    } catch { return; }
    if (!alive || !text || (text === last.text && Date.now() - last.at < 3500)) return;
    last = { text, at: Date.now() };
    const p = parseTicket(text);
    if (p) check(p); else show('invalid', { detail: 'Scan the QR code on the event ticket.' });
  }

  async function open() {
    if (!navigator.mediaDevices?.getUserMedia || !isSecureContext) { hint.textContent = 'The camera needs a secure page (HTTPS). You can still enter a code below.'; return; }
    start.disabled = true;
    hint.textContent = 'Waiting for camera permission…';
    try {
      const acquired = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (!alive) { acquired.getTracks().forEach((t) => t.stop()); return; }
      stream = acquired;
      if ('BarcodeDetector' in window) detector = new BarcodeDetector({ formats: ['qr_code'] });
      else jsqr ??= (await import('jsqr')).default;
      if (!alive) return;
      video.srcObject = stream; video.hidden = false; await video.play();
      if (!alive) return;
      idle.hidden = true; frame.hidden = false; camera.hidden = false; stop.hidden = false;
      if (document.activeElement === start || document.activeElement === document.body) stop.focus();
      timer = setInterval(read, 220);
    } catch (error) {
      if (alive) {
        close();
        hint.textContent = error?.name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in your browser, or enter a code below.' : 'The camera could not start. You can still enter a code below.';
      }
    } finally { start.disabled = false; }
  }
  function close(restoreFocus = false) {
    clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null;
    video.hidden = true; frame.hidden = true; camera.hidden = true; stop.hidden = true; idle.hidden = false;
    hint.textContent = 'Start the camera to scan, or enter a ticket code below.';
    if (restoreFocus) start.focus();
  }

  show('ready', { detail: 'Scan a ticket or enter its code.' });
  box.replaceChildren(h('div', { class: 'ev-scan ev-scan-detail' }, stage, out, tally, manual));
  return () => { alive = false; close(); };
}
