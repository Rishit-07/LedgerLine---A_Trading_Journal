import { bindMobileSheetDismiss } from './mobile-sheet.js';
import { resolveNavLayout } from './workspace-nav-layout.js';
import { DOCKED_SIDEBAR, DOCK_QUERY, bindDock } from './nav-dock.js';

const menuIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg>';

export function bindWorkspaceMenu(page, signal, { mobileOnly = false, desktopTarget, scrollTop } = {}) {
  const menu = page.querySelector('[data-dash-menu]');
  const nav = page.querySelector('.dash-navigation');
  const sidebar = page.querySelector('.dash-sidebar');
  if (!menu || !nav || !sidebar) return;

  sidebar.id ||= 'dash-sidebar-panel';
  menu.setAttribute('aria-controls', sidebar.id);
  const header = sidebar.querySelector('.dash-sidebar-header');
  const here = nav.querySelector('a[aria-current="page"]');
  const label = document.createElement('span');
  label.className = 'nav-current';
  label.textContent = here ? here.textContent.trim() : 'Menu';
  menu.before(label);
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'btn btn-secondary nav-trigger';
  trigger.dataset.navTrigger = '';
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', sidebar.id);
  trigger.innerHTML = menuIcon + '<span>Menu</span>';
  if (!mobileOnly) page.querySelector('.dash-toolbar')?.prepend(trigger);
  const scrim = document.createElement('div');
  scrim.className = 'nav-scrim';
  scrim.setAttribute('aria-hidden', 'true');
  page.append(scrim);
  [...nav.querySelectorAll('a')].forEach((link, i) => link.style.setProperty('--i', i));

  const phone = matchMedia('(max-width: 760px)');
  const grip = document.createElement('span');
  grip.className = 'nav-sheet-grip';
  grip.setAttribute('aria-hidden', 'true');
  sidebar.prepend(grip);
  const positionDrawer = () => {
    if (phone.matches) return;
    const bounds = trigger.getBoundingClientRect();
    const zoom = trigger.currentCSSZoom || parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-zoom')) || 1;
    const width = bounds.width / zoom;
    const height = bounds.height / zoom;
    const x = Math.max(0, bounds.left / zoom);
    const y = Math.max(0, bounds.top / zoom);
    const left = Math.min(x, Math.max(0, sidebar.offsetWidth - width));
    const top = Math.min(y, Math.max(0, sidebar.offsetHeight - height));
    sidebar.style.setProperty('--nav-trigger-top', top + 'px');
    sidebar.style.setProperty('--nav-trigger-left', left + 'px');
    sidebar.style.setProperty('--nav-trigger-width', width + 'px');
    sidebar.style.setProperty('--nav-trigger-height', height + 'px');
    // On ultrawide screens only, bridge the gap from the centered toolbar to the drawer.
    sidebar.style.setProperty('--nav-trigger-overflow', (x - left) + 'px');
  };
  const parts = [...sidebar.children].filter((el) => el !== header);
  /* Closed, the drawer (or the pill's card) must not be reachable with the keyboard. */
  const dock = matchMedia(DOCK_QUERY);
  const isDocked = () => mobileOnly ? !phone.matches : DOCKED_SIDEBAR && dock.matches;
  const sync = (open) => {
    if (isDocked()) {
      for (const el of parts) el.inert = false;
      sidebar.inert = false; header.inert = false;
      for (const b of [menu, trigger]) b.setAttribute('aria-expanded', 'false');
      return;
    }
    const hidden = !open;
    for (const el of parts) el.inert = hidden && phone.matches;
    if (!phone.matches) { sidebar.inert = hidden; header.inert = false; } else sidebar.inert = false;
    for (const b of [menu, trigger]) b.setAttribute('aria-expanded', String(open));
    menu.textContent = open ? 'Close' : 'Menu';
    menu.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  };
  const changeMenu = (open, restore = false) => {
    if (open) positionDrawer();
    page.toggleAttribute('data-menu-open', open);
    sync(open);
    if (open) {
      const link = nav.querySelector('a[aria-current="page"]') || nav.querySelector('a');
      if (link) {
        const focusLink = () => {
          if (!page.hasAttribute('data-menu-open') || !page.isConnected) return;
          link.focus({ preventScroll: true });
          if (mobileOnly && document.activeElement === link) {
            const item = link.getBoundingClientRect();
            const view = nav.getBoundingClientRect();
            if (item.bottom > view.bottom) nav.scrollTop += item.bottom - view.bottom;
            else if (item.top < view.top) nav.scrollTop -= view.top - item.top;
          }
        };
        if (mobileOnly) {
          // Wait for the closed state’s inert and visibility changes, and let the
          // activating tap finish before moving focus from the menu button.
          requestAnimationFrame(() => requestAnimationFrame(focusLink));
        } else {
          focusLink();
        }
      }
    } else if (restore) (phone.matches ? menu : trigger).focus({ preventScroll: true });
  };
  bindMobileSheetDismiss(grip, {
    isOpen: () => phone.matches && page.hasAttribute('data-menu-open'),
    dismiss: () => changeMenu(false, true), signal,
  });
  // Crossing from bottom sheet to drawer (for example on phone rotation)
  // changes presentation only. Keep the links and focus available in the new layout.
  const syncLayout = () => {
    const active = document.activeElement;
    const inSidebar = parts.some(part => part.contains(active));
    if (mobileOnly) {
      const open = phone.matches && page.hasAttribute('data-menu-open');
      page.toggleAttribute('data-menu-open', open);
      sync(open);
      if (!phone.matches && (sidebar.contains(active) || page.hasAttribute('data-phone-nav-focus'))) {
        desktopTarget?.()?.focus({ preventScroll: true });
      }
      page.removeAttribute('data-phone-nav-focus');
      return;
    }
    const { open, destination } = resolveNavLayout({
      docked: isDocked(), phone: phone.matches, wasOpen: page.hasAttribute('data-menu-open'),
      inSidebar, onTrigger: active === menu || active === trigger,
    });
    page.toggleAttribute('data-menu-open', open);
    sync(open);
    if (open) positionDrawer();
    const target = destination === 'link' ? (nav.querySelector('a[aria-current="page"]') || nav.querySelector('a'))
      : destination === 'menu' ? menu : destination === 'trigger' ? trigger : null;
    if (target && target !== active) target.focus({ preventScroll: true });
  };
  if (mobileOnly) {
    sidebar.addEventListener('focusin', () => page.setAttribute('data-phone-nav-focus', ''), { signal });
    page.addEventListener('focusin', event => {
      if (!sidebar.contains(event.target)) page.removeAttribute('data-phone-nav-focus');
    }, { signal });
  } else {
    dock.addEventListener('change', syncLayout, { signal });
    bindDock(nav, signal);
  }
  phone.addEventListener('change', syncLayout, { signal });
  if (!mobileOnly && typeof ResizeObserver === 'function') {
    const drawerObserver = new ResizeObserver(() => {
      if (page.hasAttribute('data-menu-open')) positionDrawer();
    });
    drawerObserver.observe(trigger);
    drawerObserver.observe(document.documentElement);
    addEventListener('pagehide', (event) => { if (!event.persisted) drawerObserver.disconnect(); }, { signal });
    signal?.addEventListener('abort', () => drawerObserver.disconnect(), { once: true });
  }
  sync(false);
  menu.addEventListener('click', () => changeMenu(!page.hasAttribute('data-menu-open'), true));
  trigger.addEventListener('click', () => changeMenu(true));
  scrim.addEventListener('click', () => changeMenu(false, true));
  nav.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a');
    if (!link || !page.hasAttribute('data-menu-open')) return;
    if (phone.matches && link.href === location.href) {
      event.preventDefault();
      changeMenu(false, true);
      const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
      if (scrollTop) scrollTop(behavior);
      else page.querySelector('.dash-content')?.scrollTo({ top: 0, behavior });
      return;
    }
    changeMenu(false);
  });
  sidebar.querySelector('.dash-sidebar-log')?.addEventListener('click', () => changeMenu(false));
  page.addEventListener('keydown', (event) => {
    if (!page.hasAttribute('data-menu-open') || page.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') { event.preventDefault(); changeMenu(false, true); return; }
    if (event.key !== 'Tab') return;
    const items = [...sidebar.querySelectorAll('a[href], button:not([disabled])')].filter((el) => el.offsetParent !== null && !el.closest('[inert]'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (!sidebar.contains(document.activeElement)) { event.preventDefault(); first.focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  const find = nav.querySelector('[data-dash-find]');
  find?.addEventListener('click', () => {
    // Focus the visible search trigger so closing the dialog never returns to a hidden button.
    const jump = page.querySelector('[data-dash-jump]');
    if (!jump) return;
    changeMenu(false);
    jump.focus({ preventScroll: true });
    jump.click();
  });
  for (const toggle of nav.querySelectorAll('[data-dash-group]')) {
    const group = document.getElementById(toggle.getAttribute('aria-controls'));
    if (!group) continue;
    const changeGroup = (open) => {
      toggle.setAttribute('aria-expanded', String(open));
      group.toggleAttribute('data-mobile-open', open);
    };
    changeGroup(Boolean(group.querySelector('[aria-current="page"]')));
    toggle.addEventListener('click', () => changeGroup(!group.hasAttribute('data-mobile-open')));
  }
}
