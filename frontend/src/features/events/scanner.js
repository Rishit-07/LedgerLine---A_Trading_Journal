/* The door: scan a ticket QR with the camera, or type the code. One result at a time, big and plain. */
import { h, icon } from './ui.js';
import { scanResult } from './motion.js';

const TEXT = { valid: ['Valid', 'check'], used: ['Already used', 'clock'], none: ['Not on the list', 'x'] };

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
  const hint = h('p', { class: 'ev-note', text: 'Point the camera at a guest’s QR code.' });
  const stage = h('div', { class: 'ev-video' }, video, h('span', { class: 'ev-frame', hidden: true }), hint);
  const start = h('button', { type: 'button', class: 'btn btn-primary', onclick: () => open() }, icon('scan'), 'Start camera');
  const stop = h('button', { type: 'button', class: 'btn btn-secondary', hidden: true, onclick: () => close() }, 'Stop camera');
  const out = h('div', { 'aria-live': 'polite' });
  const tally = h('p', { class: 'ev-mono', text: '' });
  const input = h('input', { name: 'code', placeholder: 'LL-ABC123', autocomplete: 'off', autocapitalize: 'characters', maxlength: 24, 'aria-label': 'Ticket code' });
  const manual = h('form', { class: 'ev-two', style: 'align-items:end', onsubmit: (ev) => { ev.preventDefault(); const p = parseTicket(input.value); if (!p) return show('none', ''); input.value = ''; check(p); } },
    h('label', { class: 'ev-f' }, h('span', { text: 'Or type the code' }), h('span', { class: 'n-in' }, input)), h('button', { type: 'submit', class: 'btn btn-secondary' }, 'Check code'));

  function show(kind, name, at) {
    const [label, ic] = TEXT[kind];
    const card = h('div', { class: 'ev-result ' + kind, role: 'status' }, h('span', { 'data-mark': '' }, icon(ic, 26)), h('div', {}, h('b', { text: label }), name ? h('span', { text: name }) : null, at ? h('small', { class: 'ev-mono', style: 'display:block', text: 'Checked in ' + new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }) : null));
    out.replaceChildren(card);
    scanResult(card, kind === 'valid');
    if (kind === 'valid') navigator.vibrate?.(60); else navigator.vibrate?.([80, 60, 80]);
  }
  async function check(p) {
    if (busy) return; busy = true;
    try {
      const r = await request('/api/events', 'POST', { action: 'scan', slug, ...p });
      show(r.result === 'valid' ? 'valid' : r.result === 'used' ? 'used' : 'none', r.name ?? '', r.at);
      if (r.result === 'valid') { count++; tally.textContent = `${count} checked in on this device`; onCheckedIn?.(); }
    } catch (error) { out.replaceChildren(h('p', { class: 'ev-error', role: 'alert', text: error.message })); }
    finally { setTimeout(() => { busy = false; }, 1400); }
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
    if (!text || (text === last.text && Date.now() - last.at < 3500)) return;
    last = { text, at: Date.now() };
    const p = parseTicket(text);
    if (p) check(p); else show('none', '');
  }

  async function open() {
    if (!navigator.mediaDevices?.getUserMedia || !isSecureContext) { hint.textContent = 'The camera needs a secure page (https). You can still type the code below.'; return; }
    start.disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if ('BarcodeDetector' in window) detector = new BarcodeDetector({ formats: ['qr_code'] });
      else jsqr ??= (await import('jsqr')).default;
      video.srcObject = stream; video.hidden = false; await video.play();
      stage.querySelector('.ev-frame').hidden = false; hint.hidden = true;
      start.hidden = true; stop.hidden = false;
      timer = setInterval(read, 220);
    } catch (error) {
      hint.textContent = error?.name === 'NotAllowedError' ? 'Camera access was blocked. Allow it for this site in your browser, or type the code below.' : 'The camera could not start. You can type the code below.';
      hint.hidden = false;
    } finally { start.disabled = false; }
  }
  function close() {
    clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null;
    video.hidden = true; stage.querySelector('.ev-frame').hidden = true; hint.hidden = false; start.hidden = false; stop.hidden = true;
  }

  box.replaceChildren(h('div', { class: 'ev-scan' }, stage, h('div', { class: 'ev-actions' }, start, stop), out, tally, manual));
  return () => { alive = false; close(); };
}
