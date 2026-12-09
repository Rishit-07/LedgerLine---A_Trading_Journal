import { setWorkspaceLinkRouter } from './navigation.js';
import { roomPath } from '../features/community/routes.js';
import { prepareWorkspaceRoute } from './workspace-route-adapters.js';
import { workspaceMorphPath } from './workspace-soft-path.js';
import { playWorkspaceMorph, workspaceMorphSurface } from './page-morph.js';
import './workspace-soft-nav.css';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One document for the supported workspace routes. Deep links and other routes keep normal navigation. */
export async function startWorkspaceSoftNavigation(landing, options) {
  const root = document.documentElement;
  const tag = 'ledgerlineWorkspaceEntry';
  const session = String(performance.timeOrigin);
  const scrolls = new Map();
  const scrollport = page => page.querySelector('.dash-pane > .dash-content') ?? window;
  const scrollTo = (page, top) => scrollport(page).scrollTo({ top, behavior: 'instant' });
  let count = 0, revision = 0, effect, fallback, controller = new AbortController();
  let displayedPath = options.path;
  let entry = session + ':' + count;
  history.replaceState({ ...history.state, [tag]: entry }, '');
  history.scrollRestoration = 'manual';
  const prepared = await prepareWorkspaceRoute(displayedPath, options.request, { initial: true });
  const openWithinWorkspace = value => {
    let url;
    try { url = new URL(value, location.href); } catch { return false; }
    const path = workspaceMorphPath(url, location.origin);
    if (!path || path === displayedPath) return false;
    void navigate(url);
    return true;
  };
  let { page, ready } = prepared(landing, { ...options, signal: controller.signal, openWithinWorkspace });
  options.onRoute?.(displayedPath, controller.signal);

  const navigate = async (url, restoredEntry = null) => {
    const path = workspaceMorphPath(url, location.origin);
    const serial = ++revision;
    const numberOf = value => Number(value.slice(value.lastIndexOf(':') + 1));
    const forward = restoredEntry == null || numberOf(restoredEntry) > numberOf(entry);
    const direction = (forward ? 1 : -1) * (getComputedStyle(root).direction === 'rtl' ? -1 : 1);
    effect?.skipTransition();
    fallback?.cancel();
    scrolls.set(entry, scrollport(page).scrollTop ?? window.scrollY);
    let prepare;
    try {
      prepare = await prepareWorkspaceRoute(path, options.request);
    } catch {
      if (revision === serial) {
        if (restoredEntry === null) location.assign(url.href);
        else location.reload();
      }
      return;
    }
    if (revision !== serial) return;
    let mounted = false;
    let fresh, nextController;
    function mount() {
      if (revision !== serial || mounted) return;
      mounted = true;
      page.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
      if (restoredEntry === null) {
        entry = session + ':' + ++count;
        history.pushState({ [tag]: entry }, '', url);
      } else {
        entry = restoredEntry;
      }
      displayedPath = path;
      controller.abort();
      nextController = controller = new AbortController();
      try {
        fresh = prepare(page, { ...options, path, signal: controller.signal, morph: true, openWithinWorkspace });
      } catch {
        location.reload();
        return;
      }
      page = fresh.page;
      options.onRoute?.(path, controller.signal);
      scrollTo(page, 0);
      if (restoredEntry === null) {
        const heading = page.querySelector('h1');
        if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
      }
      void fresh.ready.then(() => {
        if (nextController.signal.aborted || restoredEntry === null) return;
        scrollTo(page, scrolls.get(restoredEntry) ?? 0);
      });
      // Snapshot the bound screen rather than its skeleton when data is already available.
      return Promise.race([fresh.ready, new Promise(resolve => setTimeout(resolve, 110))]);
    }
    const clearMorph = () => { delete root.dataset.workspaceMorph; delete root.dataset.workspaceDirection; };
    const reflowFallback = () => {
      clearMorph();
      if (mounted) { playWorkspaceMorph(workspaceMorphSurface(page), true, direction); return; }
      fallback = playWorkspaceMorph(workspaceMorphSurface(page), false, direction);
      const finish = () => {
        if (serial !== revision) return;
        mount();
        playWorkspaceMorph(workspaceMorphSurface(page), true, direction);
      };
      if (fallback) void fallback.finished.then(finish, finish);
      else finish();
    };
    if (!reduced() && typeof document.startViewTransition === 'function') {
      root.dataset.workspaceMorph = '';
      root.dataset.workspaceDirection = direction > 0 ? 'forward' : 'back';
      try {
        const running = effect = document.startViewTransition(mount);
        void running.updateCallbackDone.catch(() => { if (revision === serial) mount(); });
        void running.ready.catch(() => { if (revision === serial && mounted) reflowFallback(); });
        void running.finished.catch(() => {}).finally(() => {
          if (effect === running) { effect = null; clearMorph(); }
        });
      } catch {
        reflowFallback();
      }
    } else {
      reflowFallback();
    }
  };

  setWorkspaceLinkRouter((anchor, destination) => {
    if (!page.contains(anchor)) return false;
    return openWithinWorkspace(destination);
  });

  addEventListener('popstate', event => {
    const url = new URL(location.href);
    // The Club screen already handles its own room, thread, and tab history.
    if (url.pathname === displayedPath || (displayedPath === '/clubs' && url.pathname.startsWith('/clubs/') && roomPath(url.pathname))) return;
    const key = event.state?.[tag];
    if (!workspaceMorphPath(url, location.origin) || typeof key !== 'string' || !key.startsWith(session + ':')) {
      location.reload();
      return;
    }
    void navigate(url, key);
  });
  return ready;
}
