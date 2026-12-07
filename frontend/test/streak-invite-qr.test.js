import { strict as assert } from 'node:assert';
import test from 'node:test';
import QRCode from 'qrcode';
import { drawScannableInviteQr } from '../src/pages/streak-invite-qr.js';
import { streakInvitePath } from '../src/streak-invite.js';

test('friend invite QR preserves every module and the four-module white margin', async () => {
  const path = streakInvitePath('/streak/invite', '123e4567-e89b-12d3-a456-426614174000');
  const link = new URL(path, 'https://ledgerline.ledgerline-team.workers.dev').href;
  let pixels;
  const ctx = {
    clearRect() {},
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (image) => { pixels = image.data; },
  };
  const canvas = { style: { removeProperty(name) { delete this[name]; } }, getContext: () => ctx };
  await drawScannableInviteQr(canvas, link);
  const { modules } = QRCode.create(link, { errorCorrectionLevel: 'M' });
  const margin = 4, scale = 12, side = modules.size + 2 * margin;
  assert.equal(canvas.width, side * scale);
  assert.equal(canvas.height, canvas.width);
  assert.equal(canvas.style.width, undefined);
  assert.equal(canvas.style.height, undefined);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const inCode = row >= margin && col >= margin && row < side - margin && col < side - margin;
      const dark = inCode && modules.get(row - margin, col - margin);
      const index = (row * canvas.width + col) * scale * 4;
      assert.equal(pixels[index], dark ? 23 : 255, `QR module at row ${row}, column ${col}`);
      assert.equal(pixels[index + 3], 255);
    }
  }
});
