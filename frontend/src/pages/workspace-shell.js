import { notifyStreak } from './streak-view.js';
import { streakChip, paintStreakChip } from './streak-chip.js';
import dashboardMarkup from './dashboard.html?raw';
import { bindPageTheme, mountPage } from './shared.js';
import '@fontsource/instrument-serif/latin-400.css';
import './dashboard.css';
import './workspace.css';

export function prepareTradingShell(template) {
  const toolbar = template.content.querySelector('.dash-toolbar');
  const limit = template.content.querySelector('.dash-side-limit');
  limit.hidden = true;
  const actions = toolbar.querySelector('.dash-actions');
  actions.insertAdjacentHTML('afterbegin', streakChip);
  const avatar = template.content.querySelector('.dash-avatar').cloneNode(true);
  const profile = document.createElement('a');
  profile.className = 'btn btn-secondary workspace-profile';
  profile.href = '/profile';
  profile.setAttribute('aria-label','Open your profile');
  profile.append(avatar);
  actions.append(profile);
  return toolbar;
}

/** The sidebar's Streak link shows a small count while invites or battle challenges wait for an answer. */
export function bindSocialPin(page, request) {
  const pin = page.querySelector('[data-social-pin]');
  if (!request) return;
  const refresh = () => !pin ? Promise.resolve() : request("/api/streak/social", "GET").then(({ pending }) => {
    pin.textContent = pending > 0 ? String(Math.min(pending, 99)) : '';
    pin.hidden = !(pending > 0);
    pin.parentElement?.setAttribute('aria-label', pending > 0 ? 'Streak, ' + pending + ' waiting for you' : 'Streak');
  }).catch(() => {});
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
    if (menuButton) { if (count) menuButton.dataset.unread = String(count); else delete menuButton.dataset.unread; }
    if (communityPin) {
      communityPin.textContent = count ? String(count) : '';
      communityPin.hidden = !count;
      communityPin.parentElement.setAttribute('aria-label', count ? 'Community, ' + count + ' unread messages' : 'Community');
    }
  };
  const refreshChat = () => request('/api/chat?unread=1', 'GET').then(({ unread }) => paintChat(unread)).catch(() => {});
  const onChat = (event) => { if (!page.isConnected) removeEventListener('ledgerline:chat-unread', onChat); else paintChat(event.detail); };
  addEventListener('ledgerline:chat-unread', onChat);
  void refresh();
  void refreshChat();
  const timer = setInterval(() => { if (!page.isConnected) clearInterval(timer); else if (!document.hidden) { void refresh(); void refreshChat(); } }, 15000);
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

export function bindWorkspaceAccount(page, { name, photoUrl, signOut, status }) {
  const account = page.querySelector('[data-dash-account]');
  const trigger = account.querySelector('[data-account-trigger]');
  const links = account.querySelector('nav');
  const displayName = name?.trim() || 'Your account';
  account.querySelector('[data-account-name]').textContent = displayName;
  const initials = displayName.split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('').toLocaleUpperCase();
  for(const label of page.querySelectorAll('[data-account-initials]')) label.textContent=initials;
  if (typeof photoUrl === 'string' && (/^(https:\/\/|data:image\/jpeg;base64,)/i).test(photoUrl)) {
    for(const photo of page.querySelectorAll('[data-account-photo]')){
      photo.addEventListener('load', () => { photo.hidden = false; }, { once: true });
      photo.src = photoUrl;
    }
  }
  function toggle(open) {
    trigger.setAttribute('aria-expanded', String(open));
    links.hidden = !open;
  }
  trigger.addEventListener('click', () => toggle(links.hidden));
  account.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || links.hidden) return;
    event.preventDefault();
    toggle(false);
    trigger.focus();
  });
  account.addEventListener('focusout', (event) => { if (!account.contains(event.relatedTarget)) toggle(false); });
  page.addEventListener('pointerdown', (event) => { if (!account.contains(event.target)) toggle(false); });
  const signOutButton = account.querySelector('[data-sign-out]');
  signOutButton.addEventListener('click', async () => {
    signOutButton.disabled = true;
    try { await signOut(); location.replace('/'); }
    catch { status.textContent = 'Unable to sign out. Try again.'; signOutButton.disabled = false; }
  });
}

export function bindWorkspaceMenu(page) {
  const menu = page.querySelector('[data-dash-menu]');
  const nav = page.querySelector('.dash-navigation');
  if (!menu || !nav) return;

  const changeMenu = (open) => {
    page.toggleAttribute('data-menu-open', open);
    menu.setAttribute('aria-expanded', String(open));
  };
  menu.addEventListener('click', () => changeMenu(!page.hasAttribute('data-menu-open')));
  page.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.key !== 'Escape' || !page.hasAttribute('data-menu-open') ||
        !event.target.closest?.('.dash-sidebar') || page.querySelector('dialog[open]')) return;
    event.preventDefault();
    changeMenu(false);
    menu.focus();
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

export function mountWorkspace(landing, { mode, title, description, content, action = '', name, photoUrl, signOut }) {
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
    <main class="dash-content workspace-content">
      ${toolbar.outerHTML}
      <header class="workspace-heading"><div><h1>${title}</h1><p>${description}</p></div>${action}</header>
      <p class="dash-status" data-workspace-status role="status"></p>
      ${content}
    </main>${searchDialog.outerHTML}
  </div>`);
  bindPageTheme(page);
  bindWorkspaceAccount(page, { name, photoUrl, signOut, status: page.querySelector('[data-workspace-status]') });
  bindWorkspaceMenu(page);
  bindWorkspaceSearch(page);
  return page;
}

export function bindWorkspaceSearch(page) {
  const dialog=page.querySelector('[data-search-dialog]');
  const input=dialog.querySelector('input');
  const results=dialog.querySelector('[data-search-results]');
  const links=[...page.querySelectorAll('.dash-navigation a,.dash-account-popover a')];
  function render(){
    const term=input.value.toLowerCase().trim();
    results.replaceChildren(...links.filter((link)=>link.textContent.toLowerCase().includes(term)).map((source)=>{
      const result=document.createElement('a');
      result.className='n-out';
      result.href=source.href;
      result.textContent=source.textContent.trim();
      return result;
    }));
    if(!results.children.length)results.textContent='No matching pages.';
  }
  function open(){input.value='';render();dialog.showModal();input.focus();}
  page.querySelector('[data-dash-jump]').addEventListener('click',open);
  dialog.querySelector('[data-close-jump]').addEventListener('click',()=>dialog.close());
  input.addEventListener('input',render);
  input.addEventListener('keydown',(event)=>{if(event.key==='Enter')results.querySelector('a')?.click();});
  page.addEventListener('keydown',(event)=>{
    if(!(event.metaKey||event.ctrlKey)||event.key.toLowerCase()!=='k'||page.querySelector('dialog[open]'))return;
    event.preventDefault();open();
  });
}
