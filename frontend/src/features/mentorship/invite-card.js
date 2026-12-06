import QRCode from 'qrcode';
import { round, write, clubTitle, drawTally } from '../clubs/invite-card.js';
import '../clubs/invite-card.css';

/** Same card as the club invite. It carries only the space name, the QR code and "LedgerLine". */
export function drawMentorInvite(canvas, { name, link }) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image rendering is unavailable.');
  canvas.width = canvas.height = 960;
  const g = ctx.createLinearGradient(0, 0, 960, 960);
  g.addColorStop(0, '#3931aa'); g.addColorStop(1, '#5442d3');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 960, 960);
  round(ctx, 62, 57, 245, 58, 29, '#29247d');
  write(ctx, 'MENTOR INVITE', 82, 96, 27);
  write(ctx, 'You’re invited to', 64, 192, 44, '#e9e5ff');
  let size = 76; ctx.font = '800 ' + size + 'px system-ui';
  let lines = clubTitle(ctx, name);
  while (lines.length > 2 && size > 34) { size -= 4; ctx.font = '800 ' + size + 'px system-ui'; lines = clubTitle(ctx, name); }
  lines.forEach((line, i) => write(ctx, line, 60, 272 + i * (size + 3), size, '#fff', 800));
  drawTally(ctx);
  const { modules } = QRCode.create(link, { errorCorrectionLevel: 'M' });
  const unit = Math.floor(354 / (modules.size + 8)), side = (modules.size + 8) * unit;
  const x = 64 + Math.floor((354 - side) / 2), y = 396 + Math.floor((354 - side) / 2);
  round(ctx, 64, 396, 354, 354, 32, '#fff');
  ctx.fillStyle = '#fff'; ctx.fillRect(x, y, side, side); ctx.fillStyle = '#191626';
  for (let r = 0; r < modules.size; r++) for (let c = 0; c < modules.size; c++) if (modules.get(r, c)) ctx.fillRect(x + (c + 4) * unit, y + (r + 4) * unit, unit, unit);
  write(ctx, 'Scan to open the invite', 455, 694, 29, '#fff');
  write(ctx, 'then choose what to share', 455, 732, 24, '#e9e5ff', 550);
  write(ctx, 'LedgerLine', 64, 905, 37, '#e9e5ff', 800);
}

let dialog;
export function openMentorInvite({ name, link, copy }) {
  dialog?.remove();
  dialog = document.createElement('dialog'); dialog.className = 'club-share-dialog'; dialog.setAttribute('aria-labelledby', 'mi-title');
  dialog.innerHTML = `<header><h2 id="mi-title">Share this invite</h2><form method="dialog"><button class="btn btn-secondary" type="submit" autofocus>Close</button></form></header>
    <canvas width="960" height="960" role="img"></canvas>
    <p class="club-share-help">This link works once, for the person you send it to. Share it only with them.</p>
    <label class="club-share-link">Invite link<input class="n-in" type="text" readonly></label>
    <div class="club-share-actions"><button class="btn btn-primary" type="button" data-share hidden>Share</button><button class="btn btn-secondary" type="button" data-copy>Copy link</button><button class="btn btn-secondary" type="button" data-save disabled>Save image</button></div>
    <p role="status" class="club-share-status"></p>`;
  document.body.append(dialog);
  const $ = (s) => dialog.querySelector(s), canvas = $('canvas'), status = $('.club-share-status'), save = $('[data-save]'), share = $('[data-share]');
  $('input').value = link; let file = null;
  share.hidden = typeof navigator.share !== 'function';
  $('[data-copy]').onclick = async () => { await copy(link); status.textContent = 'Invite link copied.'; };
  save.onclick = () => { if (!file) return; const u = URL.createObjectURL(file), a = document.createElement('a'); a.href = u; a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); status.textContent = 'Invite card downloaded.'; };
  share.onclick = async () => {
    const title = 'Join ' + name + ' on Ledgerline', base = { title, text: title, url: link };
    try { await navigator.share(file && navigator.canShare?.({ ...base, files: [file] }) ? { ...base, files: [file] } : base); }
    catch (e) { if (e.name !== 'AbortError') status.textContent = 'Could not share here. Copy the link or save the image instead.'; }
  };
  dialog.addEventListener('close', () => { dialog?.remove(); dialog = null; file = null; });
  dialog.showModal();
  try {
    drawMentorInvite(canvas, { name, link });
    canvas.setAttribute('aria-label', 'Invite card for ' + name + ' with a QR code. The same link is available below.');
    canvas.toBlob((b) => { if (b && dialog?.open) { file = new File([b], 'ledgerline-mentor-invite.png', { type: 'image/png' }); save.disabled = false; } }, 'image/png');
  } catch { canvas.hidden = true; status.textContent = 'Could not draw the card. You can still copy the link.'; }
}
