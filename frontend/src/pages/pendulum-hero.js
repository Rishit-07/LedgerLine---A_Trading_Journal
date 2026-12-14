import { initPendulum } from '../pendulum.js';
import '@fontsource/instrument-serif/latin-400.css';
import './pendulum-hero.css';
import './pendulum-landing-flow.css';
import './landing-readability.css';

const down = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15m-5-5 5 5 5-5"/></svg>';

export function mountPendulumHero(landing) {
  const book = landing.querySelector('.ed-hero--classic');
  const pendulum = landing.querySelector('#pendulum');
  const stage = pendulum?.querySelector('[data-pd]');
  const title = pendulum?.querySelector('#pd-title');
  const heading = book?.querySelector('#ed-headline');
  const nextSection = landing.querySelector('#lp-mf');
  if (!stage || !title || !heading || !nextSection) return false;

  // Keep the existing Q&A immediately after the book, with no duplicate exhibit.
  const chapter = document.createElement('div');
  chapter.className = 'll-pendulum-hero';
  book.after(chapter);
  chapter.append(pendulum);
  pendulum.classList.add('pd-opening');
  landing.classList.add('ll-pendulum-home');

  const particles = book.classList.contains('ed-hero--particles');
  heading.innerHTML = particles ? '<span>Trade with</span> <span>intent.</span>' : '<span>Trade</span> <span>Book.</span>';
  book.id = 'trade-book';
  const startMarker = landing.querySelector('.si [data-t="#lp-hero"]');
  if (startMarker) {
    startMarker.dataset.t = '#trade-book';
    startMarker.setAttribute('aria-label', particles ? 'Trade with intent' : 'Trade Book');
  }

  // Let the cord wipe the backdrop while the text gets its own reveal track
  // above the enlarged pendulum weight.
  for (const layer of stage.querySelectorAll('.pd-layer')) {
    const copy = document.createElement('div');
    copy.className = 'pd-opening-copy';
    copy.append(...layer.childNodes);
    layer.append(copy);
  }
  stage.insertAdjacentHTML('beforeend', '<div class="pd-opening-cord" aria-hidden="true"></div>');
  stage.insertAdjacentHTML('afterend', `<div class="pd-opening-controls">
    <button type="button" class="btn btn-secondary pd-focus-pause" data-pd-pause data-no-icon>Pause pendulum motion</button>
    <button type="button" class="btn btn-secondary" data-pd-next data-no-icon hidden>Next question</button>
    <a href="#lp-mf" class="pd-scroll-next" data-no-icon>Scroll down ${down}</a>
  </div>`);
  const pause = pendulum.querySelector('[data-pd-pause]');
  const next = pendulum.querySelector('[data-pd-next]');
  // The moving chapter is below the notebook. Don't measure its layout or
  // start rendering until it comes near view. A direct jump must work too.
  const start = () => initPendulum(pendulum, { pause, next, upright: true });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      start();
    }, { rootMargin: '200px 0px' });
    observer.observe(stage);
  } else start();

  nextSection.tabIndex = -1;
  return true;
}
