// Desktop navigation: a docked sidebar instead of the slide-out drawer. Set DOCKED_SIDEBAR to false to bring
// the drawer back on every screen size. Phones and narrow windows always use the bottom menu.
export const DOCKED_SIDEBAR = true;
export const DOCK_QUERY = '(min-width: 1100px)';

export function bindDock(nav, signal) {
  if (!DOCKED_SIDEBAR) return;
  const root = document.documentElement;
  const first = !root.hasAttribute('data-nav-seen');
  root.setAttribute('data-nav-dock', '');
  root.setAttribute('data-nav-seen', '');
  if (first) root.setAttribute('data-nav-enter', '');
  setTimeout(() => root.removeAttribute('data-nav-enter'), 1200);
  // One highlight that glides to the link under the pointer or keyboard focus, and rests on the current page.
  const pill = document.createElement('span');
  pill.className = 'nav-ind';
  pill.setAttribute('aria-hidden', 'true');
  nav.prepend(pill);
  const links = [...nav.querySelectorAll('a')];
  const current = () => nav.querySelector('a[aria-current="page"]');
  const moveTo = (link, quiet) => {
    if (!link || !link.offsetHeight) { pill.style.opacity = '0'; return; }
    pill.style.transition = quiet ? 'none' : '';
    pill.style.opacity = '1';
    pill.style.transform = 'translateY(' + link.offsetTop + 'px)';
    pill.style.height = link.offsetHeight + 'px';
    pill.dataset.rest = link === current() ? 'true' : 'false';
    if (quiet) { void pill.offsetHeight; pill.style.transition = ''; }
  };
  for (const link of links) {
    link.addEventListener('pointerenter', () => moveTo(link), { signal });
    link.addEventListener('focus', () => moveTo(link), { signal });
  }
  const rest = () => moveTo(current());
  nav.addEventListener('pointerleave', rest, { signal });
  nav.addEventListener('focusout', (event) => { if (!nav.contains(event.relatedTarget)) rest(); }, { signal });
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => moveTo(current(), true));
    observer.observe(nav);
    signal?.addEventListener('abort', () => observer.disconnect(), { once: true });
  }
  requestAnimationFrame(() => moveTo(current(), true));
}
