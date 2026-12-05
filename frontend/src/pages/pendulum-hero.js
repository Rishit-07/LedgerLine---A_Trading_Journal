import { initPendulum } from '../pendulum.js';
import '@fontsource/instrument-serif/latin-400.css';
import './pendulum-hero.css';
import './pendulum-landing-flow.css';
import './landing-readability.css';

const down = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15m-5-5 5 5 5-5"/></svg>';

export function mountPendulumHero(landing, openBook) {
  const book = landing.querySelector('.ed-hero--classic');
  const pendulum = landing.querySelector('#pendulum');
  const stage = pendulum?.querySelector('[data-pd]');
  const title = pendulum?.querySelector('#pd-title');
  const previousHeading = book?.querySelector('#ed-headline');
  if (!stage || !title || !previousHeading) return false;

  // Move the actual Q&A exhibit rather than duplicating it or recreating the tile.
  // Keep #pendulum valid for existing deep links and #lp-hero for the section rail.
  const hero = document.createElement('div');
  hero.id = 'lp-hero';
  hero.className = 'll-pendulum-hero';
  book.before(hero);
  hero.append(pendulum);
  pendulum.classList.add('pd-opening');
  landing.classList.add('ll-pendulum-home');

  const pageHeading = document.createElement('h1');
  pageHeading.id = title.id;
  pageHeading.className = title.className;
  pageHeading.textContent = title.textContent;
  title.replaceWith(pageHeading);

  const heading = document.createElement('h2');
  heading.id = previousHeading.id;
  heading.tabIndex = -1;
  heading.innerHTML = '<span>Trade</span> <span>Book.</span>';
  previousHeading.replaceWith(heading);
  book.id = 'trade-book';
  // The original side rail pointed to both Start and the old lower pendulum.
  // Now each marker has a different destination; existing #pendulum links still work.
  landing.querySelector('.si [data-t="#lp-hero"]')?.setAttribute('aria-label', 'Q&A pendulum');
  const previousPendulumMarker = landing.querySelector('.si [data-t="#pendulum"]');
  if (previousPendulumMarker) {
    previousPendulumMarker.dataset.t = '#trade-book';
    previousPendulumMarker.setAttribute('aria-label', 'Trade Book');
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
    <a href="#trade-book" class="pd-open-book" data-no-icon>Scroll down ${down}</a>
  </div>`);
  const pause = pendulum.querySelector('[data-pd-pause]');
  const next = pendulum.querySelector('[data-pd-next]');
  initPendulum(pendulum, { pause, next, upright: true });

  pendulum.querySelector('.pd-open-book').addEventListener('click', (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== '#trade-book') history.pushState(null, '', '#trade-book');
    heading.focus({ preventScroll: true });
    openBook(book);
  });
  return true;
}
