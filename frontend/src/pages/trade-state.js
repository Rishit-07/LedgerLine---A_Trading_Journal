// One status surface for the existing import steps. No estimated progress.
export function paintTradeState(element, state, copy, detail = '') {
  if (!element) return;
  element.dataset.tradeState = state;
  if (element.textContent !== copy) element.textContent = copy;
  element.hidden = !copy;
  if (detail) {
    const heading = document.createElement('strong');
    const body = document.createElement('span');
    heading.textContent = copy;
    body.textContent = detail;
    element.replaceChildren(heading, body);
  }
}

export function tradeHistoryState({ online, total, visible, hasOlder }) {
  if (!online && !total) return 'offline';
  if (!total) return 'empty';
  if (!visible) return 'filtered';
  return hasOlder ? 'limited' : 'ready';
}

export function importReceipt(saved, duplicates) {
  return [
    saved === 1 ? '1 trade imported.' : saved + ' trades imported.',
    duplicates === 1 ? '1 duplicate skipped.' : duplicates + ' duplicates skipped.',
  ].join(' ');
}
