import { notifyStreak } from './streak-view.js';
import { streakChip, paintStreakChip, paintStreakPending } from './streak-chip.js';
import dashboardMarkup from './dashboard.html?raw';
import { mountPage } from './shared.js';
import { bindWorkspaceSearch } from './workspace-search.js';
import { bindAccountMenu } from './account-menu.js';
import { bindWorkspaceMenu } from './workspace-menu.js';
import '@fontsource/instrument-serif/latin-400.css';
import './dashboard.css';
import './workspace.css';
import './nav.css';
import './nav-dock.css';

export { bindWorkspaceMenu } from './workspace-menu.js';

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
