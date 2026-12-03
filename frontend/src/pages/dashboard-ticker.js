import { dashboardMonthResult } from './dashboard-overview.js';

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const finite = Number.isFinite;

export function dashboardTickerItems(data, streak = data.streak) {
  const items = [];
  const add = (label, value, tone = 'neutral') => items.push({ label, value, tone });
  function addResult(label, value) {
    if (!finite(value)) return;
    const formatted = dashboardMonthResult(value);
    add(label, formatted.value, formatted.tone);
  }
  if (finite(data.winRate)) add('Win rate', number.format(data.winRate) + '%');
  addResult('Average', data.average);
  if (finite(data.dailyLoss) && finite(data.dailyLossLimit)) add('Risk used', number.format(data.dailyLoss) + ' of ' + number.format(data.dailyLossLimit) + 'R');

  const setups = data.breakdown?.setup ?? [];
  const validSetup = item => typeof item?.label === 'string' && item.label.trim() && item.label !== 'No setup recorded' && finite(item.average);
  const namedSetup = setups.find(item => validSetup(item) && /^opening[ -]+range\b/i.test(item.label)) ?? setups.find(validSetup);
  if (namedSetup) addResult(namedSetup.label, namedSetup.average);

  if (finite(data.traderScore?.value)) add('Trader Score', number.format(data.traderScore.value));
  const closed = (data.recentTrades ?? []).filter(trade => trade.result !== null && finite(trade.result));
  if (closed.length && closed.every(trade => typeof trade.journaled === 'boolean')) {
    const count = closed.filter(trade => !trade.journaled).length;
    add('Recent to review', count + (count === 1 ? ' trade' : ' trades'));
  }
  if (finite(data.rulesFollowed)) add('Rules followed', number.format(data.rulesFollowed) + '%');
  if (Number.isInteger(streak) && streak >= 0) add('Journal streak', streak + (streak === 1 ? ' day' : ' days'));
  return items;
}

export function bindDashboardTicker(page, signal) {
  const ticker = page.querySelector('[data-dash-ticker]');
  const track = ticker.querySelector('[data-ticker-track]');
  const cycle = track.querySelector('[data-ticker-cycle]');
  const repeat = track.querySelector('[data-ticker-repeat]');
  const original = cycle.querySelector('ul');
  const viewport = track.parentElement;
  const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
  let copies = 0;
  function fillCopies(refresh = false) {
    const width = original.getBoundingClientRect().width;
    const count = motion.matches && ticker.hasAttribute('data-scrolls') && width
      ? Math.min(64, Math.max(1, Math.ceil(viewport.getBoundingClientRect().width / width)))
      : 0;
    if (count) track.style.setProperty('--ticker-duration', Math.max(8, width * count / 38) + 's');
    if (!refresh && count === copies) return;
    copies = count;
    cycle.replaceChildren(original, ...Array.from({length: Math.max(0, count - 1)}, () => {
      const clone = original.cloneNode(true);
      clone.setAttribute('aria-hidden', 'true');
      return clone;
    }));
    repeat.replaceChildren(...Array.from({length: count}, () => original.cloneNode(true)));
  }
  function syncMotion() {
    const animated = motion.matches && ticker.hasAttribute('data-scrolls');
    if (animated) {
      viewport.setAttribute('aria-keyshortcuts', 'Space Enter');
      viewport.setAttribute('aria-description', 'Press Space or Enter to pause or resume scrolling.');
    } else {
      viewport.removeAttribute('aria-keyshortcuts');
      viewport.removeAttribute('aria-description');
    }
    fillCopies(true);
  }
  function toggle() {
    if (motion.matches && ticker.hasAttribute('data-scrolls')) ticker.toggleAttribute('data-paused');
  }
  viewport.addEventListener('click', toggle);
  viewport.addEventListener('keydown', event => {
    if (event.repeat || !motion.matches || !ticker.hasAttribute('data-scrolls') || ![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    toggle();
  });
  const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fillCopies()) : null;
  resize?.observe(viewport);
  resize?.observe(original);
  motion.addEventListener?.('change', syncMotion, { signal });
  signal?.addEventListener('abort', () => resize?.disconnect(), { once: true });
  window.addEventListener('pagehide', event => {
    if (!event.persisted) {
      resize?.disconnect();
      motion.removeEventListener?.('change', syncMotion);
    }
  }, { signal });
  return (data, streak) => {
    const items = dashboardTickerItems(data, streak);
    original.replaceChildren(...items.map(({ label, value, tone }) => {
      const row = document.createElement('li');
      const caption = document.createElement('span');
      caption.textContent = label;
      const amount = document.createElement('strong');
      amount.textContent = value;
      amount.dataset.resultTone = tone;
      row.append(caption, ' ', amount);
      return row;
    }));
    ticker.hidden = !items.length;
    ticker.toggleAttribute('data-scrolls', Boolean(items.length));
    syncMotion();
  };
}
