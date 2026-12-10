import sharp from 'sharp';
import { checkSharedImage } from './image-moderation.js';

const maxSource = 2 * 1024 * 1024;
export const eventCoverJsonLimit = Math.ceil(maxSource / 3) * 4 + 32_768;

export async function prepareEventCover(data, uid, screen = checkSharedImage) {
  if (data === null) return null;
  const message = 'Choose a still JPG, PNG or WebP image up to 2 MB.';
  const bad = () => Object.assign(new Error(message), { status: 400, problems: { coverImage: message } });
  if (typeof data !== 'string' || data.length > Math.ceil(maxSource / 3) * 4) throw bad();
  const input = Buffer.from(data, 'base64');
  if (!input.length || input.length > maxSource || input.toString('base64') !== data) throw bad();
  let image, thumbnail, screeningImage;
  try {
    const source = sharp(input, { limitInputPixels: 24_000_000, failOn: 'warning' });
    const meta = await source.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) > 1) throw bad();
    const clean = source.rotate().resize(1280, 960, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#f6f7fa' });
    screeningImage = await clean.jpeg({ quality: 82 }).toBuffer();
    image = screeningImage;
    if (image.length > 307200) image = await sharp(screeningImage).resize({ width: 960, withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
    thumbnail = await sharp(image).resize(160, 112, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
    if (image.length > 307200 || thumbnail.length > 16384) throw bad();
  } catch { throw bad(); }
  try { await screen(screeningImage, uid); }
  catch (error) { throw Object.assign(error, { problems: { coverImage: error.message } }); }
  return { image, thumbnail };
}
