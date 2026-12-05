import '@fontsource/instrument-serif/latin-400.css';
import './pendulum-hero.css';

const arrow = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v15m-5-5 5 5 5-5"/></svg>';

export function mountPendulumHero(landing, openBook) {
  const book = landing.querySelector('.ed-hero--classic');
  if (!book) return false;

  const template = document.createElement('template');
  template.innerHTML = `<section class="ll-pendulum-hero" id="lp-hero" aria-labelledby="ll-pendulum-title">
    <div class="ll-pendulum-inner">
      <div class="ll-pendulum-head"><span>LedgerLine / Trading Journal</span><span>01 / The opening</span></div>
      <div class="ll-pendulum-content">
        <div class="ll-pendulum-copy">
          <h1 id="ll-pendulum-title">Trade with<br><em>perspective.</em></h1>
          <p>Keep the trade, the plan, and what you learned in one journal.</p>
          <div class="ll-pendulum-actions">
            <a class="btn btn-primary" href="/auth" data-account-path="/journal" data-public-account="Open your journal" data-no-icon><span data-account-label>Start your journal</span></a>
            <a class="ll-pendulum-jump" href="#trade-book" data-no-icon>See the Trade Book ${arrow}</a>
          </div>
        </div>
        <div class="ll-pendulum-art" aria-hidden="true">
          <svg class="ll-pendulum-dial" viewBox="0 0 500 420" fill="none">
            <defs><radialGradient id="ll-pendulum-light"><stop stop-color="currentColor" stop-opacity=".2"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient></defs>
            <ellipse cx="250" cy="225" rx="240" ry="202" fill="url(#ll-pendulum-light)" stroke="none"/>
            <circle cx="250" cy="220" r="164"/><circle cx="250" cy="220" r="146" stroke-dasharray="1 5"/>
            <circle cx="250" cy="220" r="122"/><path stroke-dasharray="2 7" d="M48 220h404M250 30v373"/>
            <path class="ll-pendulum-arc" d="M142 319a146 146 0 0 0 216 0"/>
            <g class="ll-pendulum-ticks"><path d="M86 220h18m292 0h18M250 56v18m0 292v18M134 104l12 12m208 208 12 12m0-232-12 12M146 324l-12 12"/></g>
          </svg>
          <div class="ll-pendulum-equipment"><div class="ll-pendulum-pin"></div><div class="ll-pendulum-swing"><div class="ll-pendulum-cable"></div>
            <div class="ll-pendulum-weight"><img src="/ledgerline-icon.svg" alt="" width="84" height="84" decoding="async"><span>LedgerLine</span></div>
          </div></div>
        </div>
      </div>
      <div class="ll-pendulum-base"><span>Plan · Log · Review</span><span>02 / The Trade Book</span></div>
    </div>
  </section>`;
  const hero = template.content.firstElementChild;
  book.id = 'trade-book';
  const previousHeading = book.querySelector('#ed-headline');
  const heading = document.createElement('h2');
  heading.id = previousHeading.id;
  heading.tabIndex = -1;
  for (const word of ['Trade', 'Book.']) {
    const label = document.createElement('span');
    label.textContent = word;
    if (heading.childElementCount) heading.append(' ');
    heading.append(label);
  }
  previousHeading.replaceWith(heading);
  book.classList.add('ll-trade-book');
  book.before(hero);
  landing.classList.add('ll-pendulum-home');

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let lastProgress = -1;
  function paint() {
    frame = 0;
    if (reduced.matches) return;
    const rect = hero.getBoundingClientRect();
    const progress = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height * .8)));
    if (progress === lastProgress) return;
    lastProgress = progress;
    const swing = -11 * Math.cos(progress * Math.PI * 1.7) * (1 - progress) + 15 * Math.sin(progress * Math.PI);
    hero.style.setProperty('--ll-swing', swing.toFixed(2) + 'deg');
  }
  function queue() {
    if (!frame && !reduced.matches) frame = requestAnimationFrame(paint);
  }
  addEventListener('scroll', queue, { passive: true, capture: true });
  addEventListener('resize', queue, { passive: true });
  reduced.addEventListener('change', queue);
  paint();

  hero.querySelector('.ll-pendulum-jump').addEventListener('click', (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== '#trade-book') history.pushState(null, '', '#trade-book');
    heading.focus({ preventScroll: true });
    openBook(book);
  });
  return true;
}
