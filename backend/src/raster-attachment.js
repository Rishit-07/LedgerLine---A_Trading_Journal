import sharp from 'sharp';

const formats = new Map([['image/jpeg', 'jpeg'], ['image/png', 'png'], ['image/gif', 'gif'], ['image/webp', 'webp']]);
const MAX_PIXELS = 16_000_000;
const MAX_FRAMES = 120;

// Decode all frames within a combined pixel budget. This is validation, not
// moderation; valid animation bytes can still be kept when screening is off.
export async function validRasterAttachment(bytes, mime) {
  const format = formats.get(mime);
  if (!format) return false;
  try {
    const raster = sharp(bytes, { animated: true, limitInputPixels: MAX_PIXELS, failOn: 'warning' });
    const {format: decoded, width, height, pages = 1, pageHeight = height} = await raster.metadata();
    if (decoded !== format || !width || !height || !pageHeight || pages < 1 || pages > MAX_FRAMES ||
        width * Math.max(height, pageHeight * pages) > MAX_PIXELS) return false;
    await raster.timeout({ seconds: 4 }).stats();
    return true;
  } catch {
    return false;
  }
}
