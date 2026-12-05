// This branch's classic comparison uses animation libraries that the
// editorial landing does not need to download on its first paint.
import { initSmoothScroll } from './smooth-scroll.js';
import { initMotion } from './motion.js';
import { initPendulum } from './pendulum.js';
import { initSectionRail } from './section-rail.js';
import { initToolWheel } from './tool-wheel.js';

export function initClassicLanding(landing, { bindPendulum = true } = {}) {
  const scroller = initSmoothScroll(landing);
  initMotion(scroller);
  if (bindPendulum) initPendulum();
  initSectionRail();
  initToolWheel(landing.querySelector(".ac-wheel"), { classicMotion: !bindPendulum });
  return scroller;
}
