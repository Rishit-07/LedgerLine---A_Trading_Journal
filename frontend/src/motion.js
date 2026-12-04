import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import './styles/hero-parallax-preview.css';
import './styles/premium-hero.css';
import './styles/premium-chapters.css';

gsap.registerPlugin(ScrollTrigger);

const one = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const clamp = gsap.utils.clamp(0, 1);

function paintHeroArtwork(hero, progress) {
  hero.style.setProperty('--hero-reveal', clamp(progress).toFixed(4));
}

function followSection(selector, update) {
  ScrollTrigger.create({
    trigger: selector,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: ({ progress }) => update(progress),
    onRefresh: ({ progress }) => update(progress),
  });
}

export function initMotion() {
  const header = one('.premium-landing .lp-top');
  if (header && 'ResizeObserver' in window) {
    const landing = header.closest('.premium-landing');
    const syncHeader = () => landing.style.setProperty('--landing-nav-height', header.offsetHeight + 'px');
    syncHeader();
    new ResizeObserver(syncHeader).observe(header);
  }
  const motion = gsap.matchMedia();
  motion.add('(prefers-reduced-motion: no-preference)', () => {
    const progressBar = one('#lp-prog');
    ScrollTrigger.create({
      start: 0,
      end: 'max',
      onUpdate: ({ progress }) => {
        progressBar.style.width = progress * 100 + '%';
      },
    });

    const reveal = (element, start) =>
      ScrollTrigger.create({
        trigger: element,
        start,
        once: true,
        onEnter: () => element.classList.add('in'),
      });
    all('[data-rv]').forEach((element) => reveal(element, 'top 90%'));

    const words = all('.lp-sw');
    followSection('#lp-mf', (progress) => {
      words.forEach((word, index) => {
        const emphasis = clamp((progress * 1.1 + .045 - (index / words.length)) * 8);
        word.style.opacity = (.35 + .65 * emphasis).toFixed(3);
      });
    });

    const counters = all('[data-count]:not(.lp-amt)'); // price amounts are driven by landing-pricing.js
    counters.forEach((element) => {
      const target = Number(element.dataset.count);
      const decimals = Number(element.dataset.dec);
      gsap.fromTo(
        element,
        { textContent: 0 },
        {
          textContent: target,
          ease: 'power2.out',
          scrollTrigger: { trigger: element, start: 'top 85%', end: 'top 35%', scrub: true },
          onUpdate: () => {
            element.textContent = Number(element.textContent).toFixed(decimals);
          },
        },
      );
    });

    return () => {
      progressBar.style.removeProperty('width');
      words.forEach((element) => element.style.removeProperty('opacity'));
    };
  });

  motion.add('(min-width: 901px) and (prefers-reduced-motion: no-preference)', () => {
    const track = one('#lp-hztrack');
    const bar = one('#lp-hzbar');
    const rail = one('.lp-hzrail');
    const numbers = all('.lp-hzn');
    const cards = all('.lp-hzc');
    followSection('#lp-hz', (progress) => {
      const width = document.documentElement.clientWidth;
      track.style.transform = 'translateX(' + -progress * Math.max(0, track.scrollWidth - width) + 'px)';
      bar.style.width = progress * rail.clientWidth + 'px';
      numbers.forEach((number, index) => {
        number.style.transform = 'translateX(' + (progress * 4 - index - 0.5) * -90 + 'px)';
      });
      cards.forEach((card) => {
        if (card.getBoundingClientRect().left < width * 0.8) card.classList.add('in');
      });
    });
    return () => [track, bar, ...numbers].forEach((element) => element.removeAttribute('style'));
  });

  // Desktop: separate the background and product cards as the page scrolls.
  // The headline and its actions scroll normally, with no opacity, blur or position effects.
  motion.add('(min-width: 901px) and (prefers-reduced-motion: no-preference)', () => {
    const hero = one('#lp-hero');
    if (hero.classList.contains('premium-hero')) return;
    const layers = all('#lp-hero [data-par]');
    function paint({ progress }) {
      paintHeroArtwork(hero, progress * 2.3);
      const distance = progress * Math.min(hero.clientHeight, 860);
      layers.forEach((layer) => {
        const depth = layer.dataset.heroDepth;
        const amount = Number(layer.dataset.par);
        const x = depth === 'process' ? -30 * progress : depth === 'streak' ? 24 * progress : 0;
        const scale = depth === 'dashboard' ? 1 + 0.075 * progress : 1;
        layer.style.transform = 'translate3d(' + x + 'px,' + distance * amount + 'px,0) scale(' + scale + ')';
      });
    }
    ScrollTrigger.create({ trigger: hero, start: 'top top', end: 'bottom top', onUpdate: paint, onRefresh: paint });
    return () => {
      hero.style.removeProperty('--hero-reveal');
      layers.forEach((layer) => layer.style.removeProperty('transform'));
    };
  });

  // On touch layouts leave the artwork in the page flow and draw the chart as it enters.
  motion.add('(max-width: 900px) and (prefers-reduced-motion: no-preference)', () => {
    const hero = one('#lp-hero');
    const artwork = one('#lp-hero .lp-hero-dashboard');
    if (!artwork) return;
    const paint = ({ progress }) => paintHeroArtwork(hero, progress);
    ScrollTrigger.create({ trigger: artwork, start: 'top 90%', end: 'top 42%', onUpdate: paint, onRefresh: paint });
    return () => hero.style.removeProperty('--hero-reveal');
  });

  // Keep the existing spot treatment on non-hero cards, with no pointer-driven hero movement.
  motion.add('(min-width: 901px) and (pointer: fine) and (prefers-reduced-motion: no-preference)', () => {
    function trackSpot(event) {
      if (event.pointerType !== 'mouse') return;
      const spot = event.target.closest('[data-spot]');
      if (!spot) return;
      const rect = spot.getBoundingClientRect();
      spot.style.setProperty('--mx', event.clientX - rect.left + 'px');
      spot.style.setProperty('--my', event.clientY - rect.top + 'px');
    }
    document.addEventListener('pointermove', trackSpot);
    return () => document.removeEventListener('pointermove', trackSpot);
  });

  document.fonts.ready.then(() => ScrollTrigger.refresh());
}
