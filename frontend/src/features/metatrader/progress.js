import { calendarCash, calendarTradeCash } from '../../pages/calendar-cash.js';
const make = (tag, className, text = '') => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export function createTradeProgress({ announce = true } = {}) {
  const element = make('div', 'mt-progress');
  const orb = make('div', 'mt-progress-orb');
  const renderer = make('div', 'mt-progress-canvas');
  const check = make('span', 'mt-progress-check', '✓');
  const message = make('p', 'mt-progress-label');
  const window = make('div', 'mt-progress-viewport');
  const feed = make('ul', 'mt-progress-feed');
  element.hidden = true;
  if (announce) message.setAttribute('role', 'status');
  else message.setAttribute('aria-hidden', 'true');
  orb.setAttribute('aria-hidden', 'true');
  feed.setAttribute('aria-label', 'Recently imported trades');
  orb.append(renderer, check); window.append(feed); element.append(orb, message, window);
  window.hidden = true;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false, busy = false, mounting = false, dispose;
  let task = Promise.resolve(), revision = 0;

  const canMove = () => visible && !reduced.matches && !document.hidden;
  async function syncOrb() {
    const wanted = busy && canMove() && element.isConnected;
    if (!wanted) { if (dispose) { dispose(); dispose = undefined; } return; }
    if (dispose || mounting) return;
    mounting = true;
    try {
      const { mountStatusOrb } = await import('./status-orb.js');
      if (busy && canMove() && element.isConnected) dispose = mountStatusOrb(renderer);
    } catch { /* Static orb and text still work without the optional animation. */ }
    finally { mounting = false; }
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    void syncOrb();
  }).observe(element);
  renderer.addEventListener('webglcontextlost', () => { renderer.hidden = true; }, true);

  function setStatus(text, phase) {
    element.hidden = false;
    element.dataset.phase = phase;
    if (message.textContent !== text) message.textContent = text;
    busy = phase === 'busy';
    void syncOrb();
  }

  function reset() {
    revision++;
    task = Promise.resolve();
    busy = false;
    element.hidden = true;
    window.hidden = true;
    feed.replaceChildren();
    void syncOrb();
  }

  function addRows(trades = []) {
    const token = revision;
    task = task.then(async () => {
      for (const trade of trades.slice(-7)) {
        if (token !== revision || !element.isConnected) return;
        const cash=calendarCash([calendarTradeCash(trade.brokerDetails)],1);
        const date = trade.closedAt ? new Date(trade.closedAt) : null;
        const row = make('li', 'mt-progress-trade');
        const meta = [trade.side === 'long' ? 'Long' : trade.side === 'short' ? 'Short' : '', date && Number.isFinite(+date) ? dateFormat.format(date) : ''].filter(Boolean).join(' · ');
        const details = make('span', 'mt-progress-details');
        details.append(make('strong', '', trade.symbol || 'Trade'), make('small', '', meta));
        const amount = make('strong', 'mt-progress-amount', cash.text==='—'?'Cash not recorded':cash.text);
        amount.title=cash.note;
        if(cash.partial) details.append(make('small','','Before charges'));
        if (cash.state > 0) amount.dataset.sign = 'positive';
        if (cash.state < 0) amount.dataset.sign = 'negative';
        row.append(details, amount);

        const oldest = feed.children.length >= 3 ? feed.firstElementChild : null;
        const animate = canMove() && typeof row.animate === 'function';
        if (oldest && animate) {
          oldest.lastElementChild.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 760, easing: 'ease-in-out', fill: 'forwards' });
          await new Promise(resolve => setTimeout(resolve, 220));
          if (token !== revision || !element.isConnected) return;
        }

        window.hidden = false;
        feed.append(row);
        if (animate) {
          const easing = 'cubic-bezier(.22,.75,.22,1)';
          const inMotion = row.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 390, easing });
          if (oldest) {
            const delta = row.offsetHeight + (parseFloat(getComputedStyle(feed).rowGap) || 0);
            oldest.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 540, easing });
            await feed.animate([{ transform: 'none' }, { transform: `translateY(-${delta}px)` }], { duration: 540, easing }).finished.catch(() => {});
          } else await inMotion.finished.catch(() => {});
        }
        oldest?.remove();
      }
    });
    return task;
  }

  return { element, reset, setStatus, addRows };
}
