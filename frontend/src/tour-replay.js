// Temporary, browser-local QA mode. Keep production first-visit claims untouched.
const prefix = 'ledgerline:tour-replay:';
const param = 'tour-replay';

export function tourReplayDestination(path, search) {
  const command = new URLSearchParams(search).get(param);
  return (path === '/dashboard' || path === '/admin') && (command === 'on' || command === 'off')
    ? path + '?' + param + '=' + command : null;
}

export function tourRequestFor(user, request) {
  if (!user?.uid) return request;
  const key = prefix + user.uid;
  try {
    const query = new URLSearchParams(location.search);
    const command = query.get(param);
    if (tourReplayDestination(location.pathname, location.search)) {
      if (command === 'on') {
        // Opening the enable link twice should not reset a login already in progress.
        if (localStorage.getItem(key) === null) localStorage.setItem(key, '{}');
      } else {
        localStorage.removeItem(key);
      }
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
      if (seen.includes(page)) return { show: false };
      localStorage.setItem(key, JSON.stringify({ authTime, seen: [...seen, page] }));
      return { show: true, replay: true };
    } catch {
      // Preview errors must not consume a permanent first-visit claim.
      return { show: false };
    }
  };
}
