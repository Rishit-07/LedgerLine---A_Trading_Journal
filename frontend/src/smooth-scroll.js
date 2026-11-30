/* Lenis smooth scrolling for the landing page, driven by the GSAP ticker so ScrollTrigger stays in sync.
   Skipped for reduced motion. Dialogs and anything marked data-lenis-prevent keep their native scrolling. */
import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

export function initSmoothScroll(landing) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  const lenis = new Lenis({
    duration: 1.1,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    prevent: (node) => Boolean(node.closest?.('dialog, [role="dialog"], [data-lenis-prevent], textarea, select')),
  });
  lenis.on('scroll', ScrollTrigger.update);
  const tick = (time) => {
    if (!landing.isConnected || landing.hidden) {
      gsap.ticker.remove(tick);
      lenis.destroy();
      return;
    }
    lenis.raf(time * 1000);
  };
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
  return lenis;
}
