// Store only the opaque checkout ID and the local return destination, never payment details.
export function checkoutPointer(storage, key) {
  return {
    read() {
      try {
        const order = JSON.parse(storage().getItem(key));
        return valid(order) ? order : null;
      } catch { return null; }
    },
    save(order) {
      if (!valid(order)) return;
      try { storage().setItem(key, JSON.stringify({id:order.id, destination:order.destination})); } catch { /* Server recovery remains available. */ }
    },
    clear() {
      try { storage().removeItem(key); } catch { /* Storage may be disabled. */ }
    },
  };
}
const valid = order => Boolean(order && typeof order.id === 'string' && /^[a-z0-9-]{1,80}$/i.test(order.id));

export function recoverCheckout(saved, pending, fallbackDestination) {
  if (valid(saved)) return saved;
  if (valid(pending)) return { ...pending, destination: fallbackDestination };
  return null;
}

// Back dismisses the sheet before leaving Subscriptions. Close / swipe / Escape
// consume the same entry; the payment order itself is not cancelled.
export function checkoutSheetHistory(history, url, key) {
  const field = 'ledgerlineCheckoutSheet';
  let leaving = false;
  const isOpen = () => history.state?.[field] === key;
  return {
    isOpen,
    open() {
      if (!isOpen() && !leaving) history.pushState({ ...history.state, [field]: key }, '', url());
    },
    close() {
      if (isOpen() && !leaving) { leaving = true; history.back(); }
    },
    sync() { leaving = false; return isOpen(); },
    clear() {
      if (!isOpen()) return;
      const next = { ...history.state };
      delete next[field];
      history.replaceState(next, '');
    },
  };
}

// A cached tab is suspended on pagehide and polled on pageshow/visibility/online.
export function checkoutPolling(run, {set = setTimeout, clear = clearTimeout, eligible}) {
  let running = false, paused = false, timer;
  function pause() { paused = true; clear(timer); }
  async function resume() {
    paused = false;
    clear(timer);
    if (running || !eligible()) return;
    running = true;
    try { await run(); }
    finally {
      running = false;
      if (!paused && eligible()) timer = set(resume, 3500);
    }
  }
  return { pause, resume };
}
