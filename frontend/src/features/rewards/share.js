/* Share or save a badge or a certificate.
   A badge is drawn to a picture on the device (name and date only, no results or money). A certificate is the PDF from the server.
   Where the browser can share files (phones, some desktops) the share sheet opens with the file; everywhere else the file is saved. */
const COLORS = { Process: '#4f5bd5', Streaks: '#d9822b', Review: '#2f8f83', Community: '#b24a6a' };
const STAR = 'M12 2.5l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.3l-5.8 3.1 1.1-6.5L2.6 9.3l6.5-.9z';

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

/** The badge as a 1080 x 1080 picture. */
export function badgePicture({ name, earnedOn, category = 'Streaks' }) {
  const size = 1080, canvas = document.createElement('canvas'); canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d'), color = COLORS[category] ?? COLORS.Process;
  ctx.fillStyle = '#F3F2EC'; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(70, 70, size - 140, size - 140, 56); ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = color; ctx.beginPath(); ctx.roundRect(70, 70, size - 140, size - 140, 56); ctx.stroke();
  ctx.textAlign = 'center'; ctx.fillStyle = color; ctx.font = '800 34px system-ui, "Segoe UI", Arial, sans-serif';
  ctx.fillText('BADGE EARNED', size / 2, 190);
  // the seal
  const cx = size / 2, cy = 450;
  ctx.fillStyle = color; ctx.globalAlpha = .14; ctx.beginPath(); ctx.arc(cx, cy, 190, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, 150, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(cx - 96, cy - 96); ctx.scale(8, 8); ctx.fillStyle = '#fff'; ctx.fill(new Path2D(STAR)); ctx.restore();
  ctx.fillStyle = '#1c1b18'; ctx.font = '800 72px system-ui, "Segoe UI", Arial, sans-serif';
  const end = wrap(ctx, name, cx, 720, 780, 84);
  if (earnedOn) { ctx.fillStyle = '#5d5c55'; ctx.font = '600 40px system-ui, "Segoe UI", Arial, sans-serif'; ctx.fillText('Earned ' + earnedOn, cx, end + 70); }
  ctx.fillStyle = '#1c1b18'; ctx.font = '800 44px system-ui, "Segoe UI", Arial, sans-serif'; ctx.fillText('Ledgerline', cx, 930);
  ctx.fillStyle = '#5d5c55'; ctx.font = '600 28px system-ui, "Segoe UI", Arial, sans-serif'; ctx.fillText('Journal the process', cx, 975);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export async function shareBadge(badge) {
  const blob = await badgePicture(badge);
  if (!blob) return 'Could not make the picture.';
  const file = new File([blob], 'ledgerline-badge-' + String(badge.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.png', { type: 'image/png' });
  return shareOrSave(file, { title: badge.name + ' on Ledgerline', text: 'I earned the ' + badge.name + ' badge on Ledgerline.' });
}

async function certificateFile(request, key) {
  const f = await request('/api/rewards/certificate?badge=' + encodeURIComponent(key), 'GET');
  const bytes = Uint8Array.from(atob(f.pdf), (c) => c.charCodeAt(0));
  return new File([bytes], f.filename, { type: 'application/pdf' });
}
export async function downloadCertificate(request, key) { const file = await certificateFile(request, key); save(file); return 'Certificate saved to your device.'; }
export async function shareCertificate(request, key, name) { const file = await certificateFile(request, key); return shareOrSave(file, { title: name + ' certificate', text: 'My ' + name + ' certificate from Ledgerline.' }); }
