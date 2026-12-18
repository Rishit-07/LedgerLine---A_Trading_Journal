import sharp from 'sharp';

const formats = new Map([['image/jpeg', 'jpeg'], ['image/png', 'png'], ['image/gif', 'gif'], ['image/webp', 'webp']]);
const MAX_PIXELS = 16_000_000;
const MAX_FRAMES = 120;

// Decode/re-encode the actual image, without copying uploaded EXIF/ICC/XMP or
// trailing bytes. Keep the accepted format and animation where already allowed.
export async function prepareRasterAttachment(bytes, mime, maxBytes) {
  const format = formats.get(mime);
  if (!format) return null;
  try {
    const raster = sharp(bytes, { animated: true, limitInputPixels: MAX_PIXELS, failOn: 'warning' });
    const {format: decoded, width, height, pages = 1, pageHeight = height, isPalette, delay, loop} = await raster.metadata();
    if (decoded !== format || !width || !height || !pageHeight || pages < 1 || pages > MAX_FRAMES ||
        width * Math.max(height, pageHeight * pages) > MAX_PIXELS) return null;
    if (pages === 1) raster.rotate();
    const animation = pages > 1 ? { delay, loop } : {};
    const options = format === 'jpeg' ? { quality: 92 }
      : format === 'png' ? { palette: isPalette === true }
      : format === 'webp' ? { quality: 90, ...animation }
      : animation;
    const output = await raster.timeout({ seconds: 4 }).toFormat(format, options).toBuffer();
    return output.length <= maxBytes ? output : null;
  } catch {
    return null;
  }
}
