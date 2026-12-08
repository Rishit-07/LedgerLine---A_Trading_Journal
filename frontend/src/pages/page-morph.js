import { appPages, adminPages } from '../routes.js';
import { roomPath } from '../features/community/routes.js';

// These are the mounted workspace surfaces, not sign-in, public pages, or the loading shell.
export const workspaceMorphSurface = page => page.querySelector('.dash-content, .ad-main');

export function isWorkspaceMorphRoute(path) {
  const canonical = path.replace(/\/+$/, '') || '/';
  return Object.hasOwn(appPages, canonical) || Object.hasOwn(adminPages, canonical) || roomPath(canonical);
}

const open = {
  clipPath: 'inset(0px -64px -64px -64px round 0px)',
  transform: 'translateY(0) scale(1)',
};
const folded = {
  clipPath: 'inset(12px 18px 28px 18px round 28px)',
  transform: 'translateY(18px) scale(.97)',
};
const folding = { ...folded, transform: 'translateY(-10px) scale(.97)' };

const activeMorphs = new WeakMap();

export function playWorkspaceMorph(surface, incoming, direction = 0) {
  if (!surface || matchMedia('(prefers-reduced-motion: reduce)').matches || typeof surface.animate !== 'function') return null;
  surface.dataset.surfaceMorph = '';
  const prior = activeMorphs.get(surface);
  const style = prior ? getComputedStyle(surface) : null;
  const start = style ? { clipPath: style.clipPath, transform: style.transform, translate: style.translate } :
    incoming ? { ...folded, translate: direction * 13 + 'px 0' } : { ...open, translate: '0px 0px' };
  const end = incoming ? { ...open, translate: '0px 0px' } : { ...folding, translate: direction * -13 + 'px 0' };
  const animation = surface.animate([start, end], {
    duration: incoming ? 390 : 210,
    easing: incoming ? 'cubic-bezier(.16,.83,.25,1)' : 'cubic-bezier(.45,0,.7,.5)',
    fill: incoming ? 'none' : 'forwards',
  });
  activeMorphs.set(surface, animation);
  prior?.cancel();
  const clear = () => {
    if (activeMorphs.get(surface) !== animation) return;
    activeMorphs.delete(surface);
    delete surface.dataset.surfaceMorph;
  };
  void animation.finished.then(clear, clear);
  return animation;
}
