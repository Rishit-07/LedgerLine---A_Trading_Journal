import QRCode from 'qrcode';
import './share-card-qr.css';

// Integer-sized modules keep the saved image sharp. Preserve the full white
// quiet zone and unmodified finder patterns; branding stays outside the code.
export function paintShareCardQr(ctx, link, x, y, size) {
  const { modules } = QRCode.create(link, { errorCorrectionLevel: 'M' });
  const margin = 4, span = modules.size + margin * 2;
  const unit = Math.floor(size / span);
  if (unit < 1) throw new Error('The link is too long to fit this QR code.');
  const offset = Math.floor((size - span * unit) / 2) + margin * unit;
  ctx.fillStyle = '#fff';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#171724';
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (modules.get(row, col)) ctx.fillRect(x + offset + col * unit, y + offset + row * unit, unit, unit);
    }
  }
}

export function openShareCardQr(link) {
  const trigger = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.className = 'share-qr-dialog n-out';
  dialog.setAttribute('aria-label','Scan QR code');
  const box = document.createElement('header');
  const heading = document.createElement('h2');
  heading.textContent = 'Scan QR code';
  const close = document.createElement('button');
  close.autofocus = true;
  close.textContent = 'Close';
  close.className = 'btn btn-secondary';
  close.addEventListener('click', () => dialog.close());
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 720;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label','Scan to open the shared link');
  paintShareCardQr(canvas.getContext('2d'),link,0,0,canvas.width);
  box.append(heading,close);
  dialog.append(box,canvas);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (trigger?.isConnected) trigger.focus();
  }, {once:true});
  document.body.append(dialog);
  dialog.showModal();
}
