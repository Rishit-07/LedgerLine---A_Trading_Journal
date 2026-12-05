const date = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const cell = (tag, value) => Object.assign(document.createElement(tag), { textContent: value });

function renderBook(book, trades) {
  if (!trades.length) {
    book.replaceChildren(cell('p', 'No trade activity in the last 42 days. Log a trade to see it here.'));
    return;
  }

  const table = document.createElement('table');
  const headings = table.createTHead().insertRow();
  for (const heading of ['Instrument', 'Opened', 'Result']) {
    const th = cell('th', heading);
    th.scope = 'col';
    headings.append(th);
  }
  const body = table.createTBody();
  for (const trade of trades.slice(0, 5)) {
    const row = body.insertRow();
    const instrument = row.insertCell();
    const link = cell('a', trade.symbol);
    link.href = '/history?' + new URLSearchParams({ tradeId: trade.id });
    instrument.append(link, cell('small', trade.side === 'long' ? 'Long' : 'Short'));
    const opened = new Date(trade.openedDay);
    row.insertCell().textContent = Number.isFinite(opened.getTime()) ? date.format(opened) : '—';
    const result = row.insertCell();
    if (Number.isFinite(trade.result)) {
      result.textContent = (trade.result > 0 ? '+' : '') + number.format(trade.result) + 'R';
      if (trade.result !== 0) result.dataset.tone = trade.result > 0 ? 'gain' : 'loss';
    } else result.textContent = 'Open';
  }
  book.replaceChildren(table);
}

export function bindDashboardDesk(page, signal) {
  const hero = page.querySelector('.desk-hero');
  const pendulum = page.querySelector('[data-desk-pendulum]');
  const book = page.querySelector('#trade-book');
  const heading = book.querySelector('h2');
  const ledger = book.querySelector('[data-desk-book]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let cleanObserver;
  let active = false;

  function paintMotion() {
    frame = 0;
    if (!page.isConnected || reduced.matches) return;
    const rect = hero.getBoundingClientRect();
    const progress = Math.max(0, Math.min(1, -rect.top / Math.max(1, rect.height * .8)));
    const angle = Math.sin(progress * Math.PI * 2) * (1 - progress) * 23;
    pendulum.style.setProperty('--desk-swing', angle + 'deg');
  }
  function schedule() {
    if (!frame && active && !reduced.matches) frame = requestAnimationFrame(paintMotion);
  }
  // A handoff driven by the user's normal scroll, not a pinned or snapped scene.
  if ('IntersectionObserver' in window) {
    cleanObserver = new IntersectionObserver(([entry]) => {
      active = entry.isIntersecting;
      if (active) schedule();
    });
    cleanObserver.observe(hero);
  } else active = true;

  const stop = new AbortController();
  addEventListener('scroll', schedule, { capture: true, passive: true, signal: stop.signal });
  addEventListener('resize', schedule, { passive: true, signal: stop.signal });
  reduced.addEventListener('change', schedule, { signal: stop.signal });
  const destroy = () => {
    stop.abort();
    cleanObserver?.disconnect();
    cancelAnimationFrame(frame);
  };
  signal?.addEventListener('abort', destroy, { once: true });
  if (signal?.aborted) destroy();

  hero.querySelector('[data-desk-jump]').addEventListener('click', () => {
    heading.focus({ preventScroll: true });
    book.scrollIntoView({ behavior: reduced.matches ? 'instant' : 'smooth', block: 'start' });
  });

  return (data) => renderBook(ledger, data.recentTrades ?? data.today);
}
