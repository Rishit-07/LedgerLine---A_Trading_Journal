import { profileInitials } from './profile-name.js';
import { node } from './workspace-ui.js';

export const avatarUrl = base64 => typeof base64 === 'string' && base64.trim()
  ? 'data:image/jpeg;base64,' + base64.replace(/\s/g, '') : '';

const photoBindings = new WeakMap();

// Never show a broken image or an initial beneath a successfully decoded photo.
// Each caller retains responsibility for which photo it is allowed to display.
export function paintAvatarPhoto(image, url) {
  const fallback = image.previousElementSibling;
  photoBindings.get(image)?.abort();
  const binding = new AbortController();
  photoBindings.set(image, binding);
  const visible = (loaded) => {
    image.hidden = !loaded;
    if (fallback) fallback.hidden = loaded;
  };
  image.setAttribute('data-avatar-photo', '');
  fallback?.setAttribute('data-avatar-text', '');
  if (!url) {
    visible(false);
    image.removeAttribute('src');
    return;
  }
  const settled = () => visible(image.complete && image.currentSrc === image.src && image.naturalWidth > 0);
  const options = { signal: binding.signal };
  image.addEventListener('load', settled, options);
  image.addEventListener('error', settled, options);
  if (image.getAttribute('src') !== url) {
    visible(false);
    image.src = url;
  }
  settled();
}

export function communityAvatar(name, photo) {
  const avatar = node('span', '', 'community-initial n-in');
  avatar.setAttribute('aria-hidden', 'true');
  avatar.append(node('span', profileInitials(name)));
  const url = avatarUrl(photo);
  if (url) {
    const image = node('img');
    image.alt = '';
    image.decoding = 'async';
    image.width = 42; image.height = 42;
    avatar.append(image);
    paintAvatarPhoto(image, url);
  }
  return avatar;
}
