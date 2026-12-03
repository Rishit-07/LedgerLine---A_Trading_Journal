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

export function bindDashboardTicker(page) {
  const ticker = page.querySelector('[data-dash-ticker]');
  const track = ticker.querySelector('[data-ticker-track]');
  const original = track.querySelector('ul');
  const toggle = ticker.querySelector('button');
  const viewport = track.parentElement;
  if (typeof ResizeObserver === 'function') {
    // Match each repeated set to at least one viewport, including desktop CSS zoom.
    const resize = new ResizeObserver(() => {
      track.style.setProperty('--ticker-width', viewport.clientWidth + 'px');
    });
    resize.observe(viewport);
    window.addEventListener('pagehide', event => { if (!event.persisted) resize.disconnect(); });
  }
  toggle.addEventListener('click', () => {
    const paused = ticker.toggleAttribute('data-paused');
    toggle.textContent = paused ? 'Play' : 'Pause';
    toggle.setAttribute('aria-label', paused ? 'Play activity ticker' : 'Pause activity ticker');
  });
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
    const duplicate = original.cloneNode(true);
    duplicate.setAttribute('aria-hidden', 'true');
    track.lastElementChild.replaceWith(duplicate);
    ticker.hidden = !items.length;
    ticker.toggleAttribute('data-scrolls', items.length > 1);
  };
}
