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
  let count = 0, revision = 0, effect, fallback, controller = new AbortController();
  let displayedPath = options.path;
  let entry = session + ':' + count;
  history.replaceState({ ...history.state, [tag]: entry }, '');
  history.scrollRestoration = 'manual';
  const prepared = await prepareWorkspaceRoute(displayedPath, options.request, { initial: true });
  let { page, ready } = prepared(landing, { ...options, signal: controller.signal });
  options.onRoute?.(displayedPath, controller.signal);

  const navigate = async (url, restoredEntry = null) => {
    const path = workspaceMorphPath(url, location.origin);
    const serial = ++revision;
    effect?.skipTransition();
    fallback?.cancel();
    scrolls.set(entry, scrollY);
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
        fresh = prepare(page, { ...options, path, signal: controller.signal, morph: true });
      } catch {
        location.reload();
        return;
      }
      page = fresh.page;
      options.onRoute?.(path, controller.signal);
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (restoredEntry === null) {
        const heading = page.querySelector('h1');
        if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
      }
      void fresh.ready.then(() => {
        if (nextController.signal.aborted || restoredEntry === null) return;
        window.scrollTo({ top: scrolls.get(restoredEntry) ?? 0, behavior: 'instant' });
      });
      // Snapshot the bound screen rather than its skeleton when data is already available.
      return Promise.race([fresh.ready, new Promise(resolve => setTimeout(resolve, 110))]);
    }
    const reflowFallback = () => {
      delete root.dataset.workspaceMorph;
      if (mounted) { playWorkspaceMorph(workspaceMorphSurface(page), true); return; }
      fallback = playWorkspaceMorph(workspaceMorphSurface(page), false);
      const finish = () => {
        if (serial !== revision) return;
        mount();
        playWorkspaceMorph(workspaceMorphSurface(page), true);
      };
      if (fallback) void fallback.finished.then(finish, finish);
      else finish();
    };
    if (!reduced() && typeof document.startViewTransition === 'function') {
      root.dataset.workspaceMorph = '';
      try {
        const running = effect = document.startViewTransition(mount);
        void running.updateCallbackDone.catch(() => { if (revision === serial) mount(); });
        void running.ready.catch(() => { if (revision === serial && mounted) reflowFallback(); });
        void running.finished.catch(() => {}).finally(() => {
          if (effect === running) { effect = null; delete root.dataset.workspaceMorph; }
        });
      } catch {
        reflowFallback();
      }
    } else {
      reflowFallback();
    }
  };

  document.addEventListener('click', event => {
    if (event.button !== 0 || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target instanceof Element && event.target.closest('a[href]');
    if (!anchor || !page.contains(anchor) || !anchor.closest('.dash-navigation, .dash-sidebar-header, .dash-account-popover, [data-search-results]')
      || anchor.hasAttribute('download') || (anchor.target && anchor.target !== '_self')) return;
    const url = new URL(anchor.href);
    const path = workspaceMorphPath(url, location.origin);
    if (!path || path === displayedPath) return;
    event.preventDefault();
    // Let the drawer's own click handler close it before capturing the animation.
    queueMicrotask(() => { void navigate(url); });
  }, { capture: true });

  addEventListener('popstate', event => {
    const url = new URL(location.href);
    if (url.pathname === displayedPath) return;
    const key = event.state?.[tag];
    if (!workspaceMorphPath(url, location.origin) || typeof key !== 'string' || !key.startsWith(session + ':')) {
      location.reload();
      return;
    }
    void navigate(url, key);
  });
  return ready;
}
