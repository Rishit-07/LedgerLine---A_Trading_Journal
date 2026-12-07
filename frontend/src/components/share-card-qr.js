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

export function openShareCardQr(link, trigger = document.activeElement) {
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

// Put the interactive hit area on the QR drawn into the preview. It is a
// native button for keyboard/touch, but neither the control nor hint is exported.
export function bindShareQrPreview(canvas, status) {
  const preview = document.createElement('div');
  preview.className = 'share-qr-preview';
  const image = document.createElement('div');
  image.className = 'share-qr-image';
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'share-qr-hit';
  trigger.setAttribute('aria-label', 'Click to enlarge QR code');
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.dataset.noIcon = '';
  const hint = document.createElement('p');
  hint.className = 'share-qr-hint';
  hint.textContent = 'Click to enlarge QR';
  canvas.before(preview);
  image.append(canvas, trigger);
  preview.append(image, hint);

  trigger.hidden = hint.hidden = true;
  return function setQr(link, [x, y, size] = [0, 0, canvas.width]) {
    trigger.hidden = hint.hidden = !link;
    trigger.onclick = null;
    if (!link) return;
    trigger.style.inset = [
      y / canvas.height,
      1 - (x + size) / canvas.width,
      1 - (y + size) / canvas.height,
      x / canvas.width,
    ].map(n => n * 100 + '%').join(' ');
    trigger.onclick = () => {
      try { openShareCardQr(link, trigger); }
      catch { status.textContent = 'Could not enlarge the QR. You can still copy the link.'; }
    };
  };
}
