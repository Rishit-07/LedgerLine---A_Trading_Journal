import './styles/connectivity.css';

export function offlineError({ attemptedWrite = false } = {}) {
  const message = attemptedWrite
    ? 'Connection lost before LedgerLine could confirm this change. Reconnect and check whether it was saved before trying again.'
    : 'You’re offline. Reconnect to the internet and try again.';
  return Object.assign(new Error(message), { reason: 'offline', attemptedWrite });
}

export function installConnectivityNotice() {
  const notice = document.createElement('p');
  notice.id = 'connection-status';
  notice.setAttribute('role', 'status');
  function update() {
    notice.hidden = navigator.onLine;
    notice.textContent = notice.hidden ? '' : 'You’re offline. Reconnect to load or save changes.';
  }
  document.body.append(notice);
  update();
  addEventListener('online', update);
  addEventListener('offline', update);
}

export async function registerOfflinePage() {
  // Reuse the push worker at the same scope; don't replace its registration.
  if ('serviceWorker' in navigator && window.isSecureContext) {
    await navigator.serviceWorker.register('/firebase-messaging-sw.js').catch(() => {});
  }
}
