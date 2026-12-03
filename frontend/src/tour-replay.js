// Temporary, browser-local QA mode. Keep production first-visit claims untouched.
const prefix = 'ledgerline:tour-replay:';
const param = 'tour-replay';

export function tourReplayEnabled(uid) {
  return Boolean(uid) && localStorage.getItem(prefix + uid) !== null;
}

export function setTourReplay(uid, enabled) {
  if (!uid) return;
  if (enabled) {
    if (!tourReplayEnabled(uid)) localStorage.setItem(prefix + uid, '{}');
  } else {
    localStorage.removeItem(prefix + uid);
  }
}

export function tourReplayDestination(path, search) {
  const command = new URLSearchParams(search).get(param);
  return (path === '/dashboard' || path === '/admin') && (command === 'on' || command === 'off')
    ? path + '?' + param + '=' + command : null;
}

export function tourRequestFor(user, request) {
  if (!user?.uid) return request;
  const key = prefix + user.uid;
  let requestedPage = null;
  try {
    const query = new URLSearchParams(location.search);
    const command = query.get(param);
    if (tourReplayDestination(location.pathname, location.search)) {
      setTourReplay(user.uid, command === 'on');
      // The explicit link opens this page's tour even if already seen today.
      if (command === 'on') requestedPage = location.pathname;
      query.delete(param);
      history.replaceState(history.state, '', location.pathname + (query.size ? '?' + query : '') + location.hash);
    }
    if (localStorage.getItem(key) === null) return request;
  } catch { return request; }

  return async (route, method, body) => {
    const page = method === 'POST' && (route === '/api/dashboard-tour' ? '/dashboard'
      : route === '/api/workspace-tour' && typeof body?.page === 'string' ? body.page : null);
    if (!page) return request(route, method, body);

    try {
      // Firebase's auth time stays stable through reloads and automatic token refreshes.
      const { authTime } = await user.getIdTokenResult();
      if (!authTime) return { show: false };
      const saved = localStorage.getItem(key);
      if (saved === null) return request(route, method, body);
      const state = JSON.parse(saved);
      const seen = state?.authTime === authTime && Array.isArray(state.seen) ? state.seen : [];
      const explicit = requestedPage === page;
      if (explicit) requestedPage = null;
      if (!seen.includes(page)) localStorage.setItem(key, JSON.stringify({ authTime, seen: [...seen, page] }));
      else if (!explicit) return { show: false };
      return { show: true, replay: true };
    } catch {
      // Preview errors must not consume a permanent first-visit claim.
      return { show: false };
    }
  };
}
