import './share.css';
/* Share or save a badge or a certificate.
   A badge is drawn to a picture on the device (name and date only, no results or money). A certificate is the PDF from the server.
   Where the browser can share files (phones, some desktops) the share sheet opens with the file; everywhere else the file is saved. */
import { themeFor, glyphFor } from './badge-icons.js';
const FONT = '"Schibsted Grotesk Variable", system-ui, "Segoe UI", Arial, sans-serif';

function save(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a'); a.href = url; a.download = file.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Opens the share sheet with the file when the browser allows it, otherwise saves it. Returns a short message for the page. */
export async function shareOrSave(file, { title, text }) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title, text }); return 'Shared.'; }
    catch (error) { if (error?.name === 'AbortError') return ''; }
  }
  save(file);
  return file.type === 'application/pdf' ? 'Certificate saved to your device.' : 'Picture saved to your device. Share it from there.';
}

function wrap(ctx, text, x, y, width, line) {
  const words = String(text).split(' '); let row = '';
  for (const word of words) {
    const next = row ? row + ' ' + word : word;
    if (ctx.measureText(next).width > width && row) { ctx.fillText(row, x, y); y += line; row = word; } else row = next;
  }
  ctx.fillText(row, x, y); return y;
}

/** One premium card, 1080 x 1350. Only the badge name, the date and "Ledgerline" are drawn: no results, no money. */
export async function sharePicture({ kind = 'badge', name, earnedOn, category = 'Streaks', days }) {
  const w = 1080, h = 1350, canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'), { top, bottom, glow } = themeFor(category);
  const bg = ctx.createLinearGradient(0, 0, w * .4, h); bg.addColorStop(0, top); bg.addColorStop(1, bottom);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  // soft light behind the seal
  const light = ctx.createRadialGradient(w / 2, 560, 40, w / 2, 560, 620); light.addColorStop(0, glow + 'cc'); light.addColorStop(1, glow + '00');
  ctx.fillStyle = light; ctx.fillRect(0, 0, w, h);
  // sparkles
  ctx.fillStyle = '#ffffff';
  for (const [x, y, r, o] of [[140, 220, 16, .9], [930, 300, 11, .7], [220, 880, 9, .6], [900, 820, 14, .8], [520, 150, 8, .6], [980, 640, 7, .5], [100, 560, 10, .6]]) {
    ctx.globalAlpha = o; ctx.beginPath(); ctx.moveTo(x, y - r * 2); ctx.quadraticCurveTo(x, y, x + r * 2, y); ctx.quadraticCurveTo(x, y, x, y + r * 2); ctx.quadraticCurveTo(x, y, x - r * 2, y); ctx.quadraticCurveTo(x, y, x, y - r * 2); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'center';
  const cx = w / 2, cy = 560;
  // rings
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 6; ctx.globalAlpha = .25; ctx.beginPath(); ctx.arc(cx, cy, 330, 0, 7); ctx.stroke();
  ctx.globalAlpha = .12; ctx.beginPath(); ctx.arc(cx, cy, 390, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
  // the medallion: a lit 3D coin where the device can draw one, a flat seal with the same icon where it cannot
  let medal = null;
  try { medal = (await import('./badge3d.js')).medalImage(category, 900); } catch { /* no WebGL: use the flat seal */ }
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.30)'; ctx.shadowBlur = 60; ctx.shadowOffsetY = 28;
  if (medal) { ctx.drawImage(medal, cx - 415, cy - 415, 830, 830); ctx.restore(); }
  else {
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy, 250, 0, 7); ctx.fill(); ctx.restore();
    const seal = ctx.createLinearGradient(cx, cy - 210, cx, cy + 210); seal.addColorStop(0, top); seal.addColorStop(1, bottom);
    ctx.fillStyle = seal; ctx.beginPath(); ctx.arc(cx, cy, 205, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.save(); ctx.translate(cx - 144, cy - 144); ctx.scale(12, 12); ctx.fill(new Path2D(glyphFor(category).path)); ctx.restore();
  }
  // words
  ctx.fillStyle = '#ffffff'; ctx.font = '800 36px ' + FONT; ctx.globalAlpha = .85;
  ctx.fillText(kind === 'streak' ? 'DAILY STREAK' : 'BADGE EARNED', cx, 930); ctx.globalAlpha = 1;
  ctx.font = '900 92px ' + FONT;
  const end = wrap(ctx, kind === 'streak' ? `I'm on a ${days} day streak!` : name, cx, 1030, 880, 100);
  if (earnedOn || kind === 'streak') { ctx.font = '600 40px ' + FONT; ctx.globalAlpha = .9; ctx.fillText(kind === 'streak' ? 'Rules kept, one day at a time' : 'Earned ' + earnedOn, cx, Math.min(end + 62, 1205)); ctx.globalAlpha = 1; }
  // brand pill
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(cx - 170, 1244, 340, 72, 36); ctx.fill();
  ctx.fillStyle = bottom; ctx.font = '800 36px ' + FONT; ctx.fillText('Ledgerline', cx, 1292);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

const slug = (v) => String(v).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
async function pictureFile(card) {
  const blob = await sharePicture(card); if (!blob) return null;
  return new File([blob], 'ledgerline-' + (card.kind === 'streak' ? card.days + '-day-streak' : slug(card.name)) + '.png', { type: 'image/png' });
}
const ICONS = {
  whatsapp: 'M12 3a9 9 0 0 0-7.7 13.6L3 21l4.5-1.2A9 9 0 1 0 12 3z M9 8c0 3 3 6 6 6l1-1.5-2-1-1 .7c-.8-.4-1.6-1.2-2-2l.7-1-1-2z',
  messages: 'M4 5h16v11H9l-5 4z',
  instagram: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  x: 'M4 4l16 16 M20 4L4 20',
  save: 'M12 4v11 M7 11l5 5 5-5 M5 20h14',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
};

/** The share sheet: the picture, then where to send it. Text links carry words only; the picture goes through "Save image", Instagram or More. */
export async function shareBadge(card) {
  const file = await pictureFile(card); if (!file) return 'Could not make the picture.';
  const text = card.kind === 'streak' ? `I'm on a ${card.days} day streak on Ledgerline.` : `I earned the ${card.name} badge on Ledgerline.`;
  const url = URL.createObjectURL(file);
  const dialog = document.createElement('dialog'); dialog.className = 'share-sheet';
  const { top, bottom } = themeFor(card.category);
  const stage = document.createElement('div'); stage.className = 'share-sheet__stage'; stage.style.background = `linear-gradient(160deg, ${top}, ${bottom})`;
  const words = document.createElement('div'); words.className = 'share-sheet__words';
  const kicker = document.createElement('small'); kicker.textContent = card.kind === 'streak' ? 'DAILY STREAK' : 'BADGE EARNED';
  const title = document.createElement('strong'); title.textContent = card.kind === 'streak' ? `I'm on a ${card.days} day streak!` : card.name;
  const when = document.createElement('span'); when.textContent = card.kind === 'streak' ? 'Rules kept, one day at a time' : (card.earnedOn ? 'Earned ' + card.earnedOn : '');
  const brand = document.createElement('em'); brand.textContent = 'Ledgerline'; brand.style.color = bottom;
  words.append(kicker, title, when, brand);
  const medalHost = document.createElement('div'); medalHost.className = 'share-sheet__medal';
  stage.append(medalHost, words);
  const head = document.createElement('p'); head.className = 'share-sheet__title'; head.textContent = 'Share';
  const grid = document.createElement('div'); grid.className = 'share-sheet__grid';
  const note = document.createElement('p'); note.className = 'share-sheet__note'; note.setAttribute('role', 'status');
  const item = (key, label, run) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-secondary btn-sm share-sheet__btn';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + ICONS[key] + '"/></svg>';
    b.append(label); b.addEventListener('click', async () => { note.textContent = (await run()) || ''; }); grid.append(b);
  };
  const open = (href) => { window.open(href, '_blank', 'noopener'); return 'Opened. Add the saved picture if you like.'; };
  const nativeShare = () => shareOrSave(file, { title: text, text });
  item('whatsapp', 'WhatsApp', () => open('https://wa.me/?text=' + encodeURIComponent(text)));
  item('messages', 'Messages', () => { location.href = 'sms:?&body=' + encodeURIComponent(text); return ''; });
  item('instagram', 'Instagram', () => (navigator.canShare?.({ files: [file] }) ? nativeShare() : (save(file), 'Picture saved. Open Instagram and add it to a story or post.')));
  item('x', 'X', () => open('https://twitter.com/intent/tweet?text=' + encodeURIComponent(text)));
  item('save', 'Save image', () => { save(file); return 'Picture saved to your device.'; });
  item('more', 'More', nativeShare);
  const close = document.createElement('button'); close.type = 'button'; close.className = 'btn btn-secondary btn-sm'; close.textContent = 'Close';
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { URL.revokeObjectURL(url); dialog.remove(); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.append(head, stage, grid, note, close); document.body.append(dialog); dialog.showModal();
  // the reveal: the medallion spins in, then the words rise one after another
  let reveal = null;
  try { const { revealMedal } = await import('./badge3d.js'); reveal = revealMedal(medalHost, card.category, { size: Math.min(300, Math.round(stage.clientWidth * 0.72) || 260) }); } catch { reveal = null; }
  if (!reveal) medalHost.hidden = true;
  const { gsap } = await import('gsap');
  gsap.fromTo(words.children, { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: 'power3.out', stagger: 0.12, delay: reveal ? 1.1 : 0.1 });
  dialog.addEventListener('close', () => reveal?.stop(), { once: true });
  return '';
}

async function certificateFile(request, key) {
  const f = await request('/api/rewards/certificate?badge=' + encodeURIComponent(key), 'GET');
  const bytes = Uint8Array.from(atob(f.pdf), (c) => c.charCodeAt(0));
  return new File([bytes], f.filename, { type: 'application/pdf' });
}
export async function downloadCertificate(request, key) { const file = await certificateFile(request, key); save(file); return 'Certificate saved to your device.'; }
export async function shareCertificate(request, key, name) { const file = await certificateFile(request, key); return shareOrSave(file, { title: name + ' certificate', text: 'My ' + name + ' certificate from Ledgerline.' }); }
