import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { paintLandingSpotlight } from './landing-spotlight.js';

gsap.registerPlugin(ScrollTrigger);

const one = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const clamp = gsap.utils.clamp(0, 1);

function followSection(selector, update, start = 'top top') {
  return ScrollTrigger.create({
    trigger: selector,
    start,
    end: 'bottom bottom',
    onUpdate: ({ progress }) => update(progress),
    onRefresh: ({ progress }) => update(progress),
  });
}

export function initMotion(scroller) {
  const motion = gsap.matchMedia();
  const notebook = one('.ll-notebook-home');
  const pendulumOpening = one('.ll-pendulum-home');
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
    if (pendulumOpening && words.length) {
      const line = words[0].parentElement;
      const paintWords = ({ progress }) => {
        words.forEach((word, index) => {
          word.style.opacity = String(.36 + .64 * clamp(progress * (words.length + 1) - index));
        });
      };
      ScrollTrigger.create({ trigger:line, start:'top 88%', end:'center 52%', onUpdate:paintWords, onRefresh:paintWords });
    }
    if (!notebook) followSection('#lp-mf', (progress) => {
      words.forEach((word, index) => {
        word.style.opacity = (index + 1) / words.length <= progress * 1.12 + 0.02 ? 1 : 0.14;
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

  const horizontalMethod = pendulumOpening ? ' and (min-aspect-ratio: 1/1)' : '';
  motion.add('(min-width: 901px) and (prefers-reduced-motion: no-preference)' + horizontalMethod, () => {
    const track = one('#lp-hztrack');
    const bar = one('#lp-hzbar');
    const rail = one('.lp-hzrail');
    const numbers = all('.lp-hzn');
    const cards = all('.lp-hzc');
    const method = followSection('#lp-hz', (progress) => {
      const width = document.documentElement.clientWidth;
      const viewportWidth = notebook ? track.parentElement.clientWidth : width;
      track.style.transform = 'translateX(' + -progress * Math.max(0, track.scrollWidth - viewportWidth) + 'px)';
      bar.style.width = progress * rail.clientWidth + 'px';
      numbers.forEach((number, index) => {
        number.style.transform = 'translateX(' + (progress * 4 - index - 0.5) * -90 + 'px)';
      });
      cards.forEach((card) => {
        if (card.getBoundingClientRect().left < width * 0.8) card.classList.add('in');
      });
    }, notebook ? () => 'top ' + notebook.querySelector('.lp-top').getBoundingClientRect().bottom + 'px' : undefined);
    const cta = track.querySelector('.sample-journal-cta');
    const keepFocusVisible = () => {
      const rect = cta.getBoundingClientRect();
      const navBottom = notebook.querySelector('.lp-top').getBoundingClientRect().bottom;
      if (rect.left >= 0 && rect.right <= innerWidth && rect.top >= navBottom && rect.bottom <= innerHeight) return;
      if (scroller) scroller.scrollTo(method.end, { immediate:true });
      else window.scrollTo({ top:method.end, behavior:'instant' });
    };
    cta?.addEventListener('focus', keepFocusVisible);
    return () => {
      cta?.removeEventListener('focus', keepFocusVisible);
      [track, bar, ...numbers].forEach((element) => element.removeAttribute('style'));
    };
  });

  motion.add('(min-width: 901px) and (pointer: fine) and (prefers-reduced-motion: no-preference)', () => {
    const hero = one('#lp-hero');
    const heroText = one('#lp-herotxt');
    const veil = one('#lp-veil');
    const layers = all('#lp-hero [data-par]');
    const tilt = one('#lp-hero [data-tilt]');
    if (!heroText || !veil || !tilt) {
      document.addEventListener('pointermove', paintLandingSpotlight);
      return () => document.removeEventListener('pointermove', paintLandingSpotlight);
    }
    const tiltX = gsap.quickTo(tilt, 'rotationX', { duration: 0.55, ease: 'power2.out' });
    const tiltY = gsap.quickTo(tilt, 'rotationY', { duration: 0.55, ease: 'power2.out' });
    let mouseX = 0.5;
    let mouseY = 0.5;
    let scroll = 0;

    function paintHero() {
      const fraction = clamp(scroll / hero.clientHeight);
      layers.forEach((layer) => {
        const sway = Number(layer.dataset.mx || 0);
        const x = (mouseX - 0.5) * sway;
        const y = scroll * Number(layer.dataset.par) + (mouseY - 0.5) * sway * 0.4;
        layer.style.transform =
          'translate3d(' + x + 'px,' + y + 'px,0) scale(' + (1 + fraction * Number(layer.dataset.zoom || 0)) + ')';
      });
      heroText.style.opacity = clamp(1 - fraction * 1.5);
      heroText.style.transform = 'translateY(' + -fraction * 90 + 'px)';
      heroText.style.filter = 'blur(' + fraction * 10 + 'px)';
      veil.style.opacity = clamp(fraction * 1.1);
    }

    function trackPointer(event) {
      if (event.pointerType !== 'mouse') return;
      const { clientX, clientY } = event;
      if (scroll < hero.clientHeight) {
        mouseX = clientX / innerWidth;
        mouseY = clientY / innerHeight;
        paintHero();
        const rect = tilt.getBoundingClientRect();
        tiltX(gsap.utils.clamp(-7, 7, ((rect.top + rect.height / 2 - clientY) / 380) * 7));
        tiltY(gsap.utils.clamp(-9, 9, ((clientX - rect.left - rect.width / 2) / 520) * 9));
      }
      paintLandingSpotlight(event);
    }

    document.addEventListener('pointermove', trackPointer);
    // Keep the original hero motion at rest while the intro owns the first scroll.
    // Measure the runway, not the temporarily translated hero, so returning to it is stable.
    const heroStart = () => {
      const runway = hero.closest('.letter-runway');
      const rect = hero.getBoundingClientRect();
      return window.scrollY + (runway ? runway.getBoundingClientRect().bottom - rect.height : rect.top);
    };
    function updateHero({ progress }) {
      scroll = progress * hero.clientHeight;
      paintHero();
    }
    ScrollTrigger.create({
      trigger: hero,
      start: heroStart,
      end: () => heroStart() + hero.getBoundingClientRect().height,
      onUpdate: updateHero,
      onRefresh: updateHero,
    });

    return () => {
      document.removeEventListener('pointermove', trackPointer);
      [heroText, veil, ...layers].forEach((element) => {
        ['opacity', 'transform', 'filter'].forEach((property) => element.style.removeProperty(property));
      });
    };
  });

  document.fonts.ready.then(() => ScrollTrigger.refresh());
}
