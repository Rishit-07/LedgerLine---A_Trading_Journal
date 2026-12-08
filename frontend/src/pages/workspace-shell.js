import { notifyStreak } from './streak-view.js';
import { streakChip, paintStreakChip, paintStreakPending } from './streak-chip.js';
import dashboardMarkup from './dashboard.html?raw';
import { mountPage } from './shared.js';
import { bindWorkspaceSearch } from './workspace-search.js';
import { bindAccountMenu } from './account-menu.js';
import { bindMobileSheetDismiss } from './mobile-sheet.js';
import { resolveNavLayout } from './workspace-nav-layout.js';
import '@fontsource/instrument-serif/latin-400.css';
import './dashboard.css';
import './workspace.css';
import './nav.css';
import './nav-dock.css';
import { DOCKED_SIDEBAR, DOCK_QUERY, bindDock } from './nav-dock.js';

export function prepareTradingShell(template) {
  const toolbar = template.content.querySelector('.dash-toolbar');
  const limit = template.content.querySelector('.dash-side-limit');
  limit.hidden = true;
  const actions = toolbar.querySelector('.dash-actions');
  actions.insertAdjacentHTML('afterbegin', streakChip);
  return toolbar;
}

/** The sidebar's Streak link shows a small count while invites or battle challenges wait for an answer. */
export function bindSocialPin(page, request, signal) {
  const pin = page.querySelector('[data-social-pin]');
  if (!request) return;
  const refresh = () => !pin ? Promise.resolve() : request('/api/streak/social','GET')
    .then(({pending})=>paintStreakPending(page,pending)).catch(()=>{});
  const chatPin = page.querySelector('[data-chat-pin]');
  const menuButton = page.querySelector('[data-dash-menu]');
  const communityPin = page.querySelector('[data-menu-chat-pin]');
  /* Shows how many chat messages wait: on the Messages link, and on the Menu button while the phone menu is closed. */
  const paintChat = (unread) => {
    const count = Number.isFinite(unread) && unread > 0 ? Math.min(unread, 99) : 0;
    if (chatPin) {
      chatPin.textContent = count ? String(count) : '';
      chatPin.hidden = !count;
      chatPin.parentElement?.setAttribute('aria-label', count ? 'Messages, ' + count + ' unread' : 'Messages');
    }
    for (const button of page.querySelectorAll('[data-dash-menu], [data-nav-trigger]')) {
      if (count) button.dataset.unread = String(count); else delete button.dataset.unread;
    }
    if (communityPin) {
      communityPin.textContent = count ? String(count) : '';
      communityPin.hidden = !count;
      communityPin.parentElement.setAttribute('aria-label', count ? 'Community, ' + count + ' unread messages' : 'Community');
    }
  };
  const refreshChat = () => request('/api/chat?unread=1', 'GET').then(({ unread }) => paintChat(unread)).catch(() => {});
  const onChat = (event) => { if (!page.isConnected) removeEventListener('ledgerline:chat-unread', onChat); else paintChat(event.detail); };
  addEventListener('ledgerline:chat-unread', onChat, { signal });
  void refresh();
  void refreshChat();
  const timer = setInterval(() => { if (!page.isConnected) clearInterval(timer); else if (!document.hidden) { void refresh(); void refreshChat(); } }, 15000);
  signal?.addEventListener('abort', () => clearInterval(timer), { once: true });
}

export function paintTradingShell(page, dashboard, streak = dashboard.streak) {
  paintStreakChip(page,streak);
  const limit = page.querySelector('.dash-side-limit');
  if (!limit || !Number.isFinite(dashboard.dailyLoss) || !(dashboard.dailyLossLimit > 0)) return;
  const meter = limit.querySelector('progress');
  meter.max = dashboard.dailyLossLimit;
  meter.value = dashboard.dailyLoss;
  meter.dataset.level = dashboard.dailyLoss >= dashboard.dailyLossLimit ? 'over' : dashboard.dailyLoss >= dashboard.dailyLossLimit * 0.75 ? 'warn' : '';
  limit.querySelector('strong').textContent = new Intl.NumberFormat('en-IN',{maximumFractionDigits:2}).format(dashboard.dailyLoss)
    + 'R of ' + dashboard.dailyLossLimit + 'R used';
  limit.hidden = false;
}

export const bindWorkspaceAccount = bindAccountMenu;

const menuIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16M4 16h16"/></svg>';

export function bindWorkspaceMenu(page, signal) {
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
  page.querySelector('.dash-toolbar')?.prepend(trigger);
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
  const isDocked = () => DOCKED_SIDEBAR && dock.matches;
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
    if (open) (nav.querySelector('a[aria-current="page"]') || nav.querySelector('a'))?.focus({ preventScroll: true });
    else if (restore) (phone.matches ? menu : trigger).focus({ preventScroll: true });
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
  phone.addEventListener('change', syncLayout, { signal });
  dock.addEventListener('change', syncLayout, { signal });
  bindDock(nav, signal);
  if (typeof ResizeObserver === 'function') {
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
      page.querySelector('.dash-content')?.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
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

export function mountWorkspace(landing, { mode, title, description, content, action = '', name, email, plan, photoUrl, signOut, signal, morph = false }) {
  const template = document.createElement('template');
  template.innerHTML = dashboardMarkup.trim();
  const sidebar = template.content.querySelector('.dash-sidebar');
  const trade = sidebar.querySelector('[data-log-trade]');
  const logLink = document.createElement('a');
  logLink.href = '/dashboard#log-trade';
  logLink.className = trade.className;
  logLink.innerHTML = trade.innerHTML;
  trade.replaceWith(logLink);
  for (const link of sidebar.querySelectorAll('a[aria-current]')) {
    link.removeAttribute('aria-current');
    link.classList.remove('n-in');
  }
  const active = sidebar.querySelector('a[href="/' + mode + '"]');
  active?.classList.add('n-in');
  active?.setAttribute('aria-current', 'page');
  const toolbar = prepareTradingShell(template, mode);
  const searchDialog = template.content.querySelector('[data-search-dialog]');
  document.title = title + ' — Ledgerline';
  const page = mountPage(landing, `<div class="n-root dashboard-page workspace-page" data-workspace-mode="${mode}">
    ${sidebar.outerHTML}
    <div class="dash-pane dash-pane-workspace">
      ${toolbar.outerHTML}
    <main class="dash-content workspace-content" tabindex="0" aria-label="Page content">
      <header class="workspace-heading"><div><h1>${title}</h1><p>${description}</p></div>${action}</header>
      <p class="dash-status" data-workspace-status role="status"></p>
      ${content}
    </main>
    </div>${searchDialog.outerHTML}
  </div>`, { animate: !morph });
  bindWorkspaceAccount(page, { name, email, plan, photoUrl, signOut, status: page.querySelector('[data-workspace-status]'), signal });
  bindWorkspaceMenu(page, signal);
  bindWorkspaceSearch(page, signal);
  return page;
}

export { bindWorkspaceSearch };
