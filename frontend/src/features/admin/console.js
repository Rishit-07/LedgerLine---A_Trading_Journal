import { tourReplayDestination, tourRequestFor } from '../../tour-replay.js';
import { bindWorkspaceGuide } from '../../pages/workspace-guide.js';
// The admin console: its own entry, its own sidebar, none of the trading app around it.
// Only the reviewer account gets in; anyone else sees the same "not found" page as any unknown address.
import { mountPage } from '../../pages/shared.js';
import { bindAccountMenu } from '../../pages/account-menu.js';
import { bindWorkspaceMenu } from '../../pages/workspace-menu.js';
import '../../pages/dashboard.css';
import '../../pages/nav.css';
import { paintAdminShortcut } from './account-preferences.js';
import { signOutCleanly } from '../../mfa.js';
import '@fontsource/instrument-serif/latin-400.css';
import '../../pages/workspace.css';
import './console.css';
import './page.css';
import './account.css';

export const NAV = [
  ['/admin', 'Home'], ['/admin/users', 'Users'], ['/admin/mentors', 'Mentor verification'],
  ['/admin/tickets', 'Support tickets'], ['/admin/chat', 'Message reports'], ['/admin/events', 'Event reports'], ['/admin/billing', 'Billing'], ['/admin/newsletter', 'Newsletter'], ['/admin/audit', 'Audit log'], ['/admin/analytics', 'Site analytics'],
  ['/admin/profile', 'Admin profile'], ['/admin/settings', 'Admin settings'],
];

const screens = {
  '/admin': () => import('./page.js').then((m) => m.adminPage),
  '/admin/users': () => import('./users.js').then((m) => m.usersPage),
  '/admin/mentors': () => import('./mentors.js').then((m) => m.mentorsPage),
  '/admin/tickets': () => import('../tickets/admin.js').then((m) => m.ticketAdminPage),
  '/admin/chat': () => import('../chat/admin.js').then((m) => m.chatAdminPage),
  '/admin/events': () => import('./events.js').then((m) => m.eventAdminPage),
  '/admin/billing': () => import('../billing-admin/page.js').then((m) => m.billingAdminPage),
  '/admin/newsletter': () => import('../newsletter/admin.js').then((m) => m.newsletterAdminPage),
  '/admin/audit': () => import('./audit.js').then((m) => m.auditPage),
  '/admin/analytics': () => import('./analytics.js').then((m) => m.analyticsPage),
  '/admin/profile': () => import('./account.js').then((m) => m.adminProfilePage),
  '/admin/settings': () => import('./account.js').then((m) => m.adminSettingsPage),
};

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function renderAdminConsole(path, landing) {
  landing.hidden = true;
  const loading = document.createElement('main');
  loading.className = 'n-root ad-shell';
  loading.setAttribute('role', 'status');
  loading.textContent = 'Loading admin console…';
  landing.after(loading);
  try {
  const { auth } = await import('../../firebase-session.js');
  let sessionTimer;
  try {
    await Promise.race([auth.authStateReady(), new Promise((_, reject) => {
      sessionTimer = setTimeout(() => reject(new Error('Sign-in timed out.')), 45000);
    })]);
  } finally { clearTimeout(sessionTimer); }
  const user = auth.currentUser;
  if (!user || user.emailVerified !== true) {
    location.replace('/auth?next=' + encodeURIComponent(tourReplayDestination(path, location.search) ?? path));
    return;
  }
  const { authenticatedRequest } = await import('../../auth.js');
  const request = (route, method, body) => authenticatedRequest(user, route, method, body);
  const screen = await screens[path]();
  const endpoint = screen.initialEndpoint?.() ?? screen.endpoint;
  let data;
  let failure;
  loading.textContent = 'Loading ' + screen.title + '…';
  try {
    try {
      data = await request(endpoint, 'GET');
    } catch (error) {
      if (![502, 503, 504].includes(error.status) && !['TypeError', 'TimeoutError', 'AbortError'].includes(error.name)) throw error;
      loading.textContent = 'Waiting for the server. Retrying ' + screen.title + '…';
      await new Promise(resolve => setTimeout(resolve, 2000));
      data = await request(endpoint, 'GET');
    }
  } catch (error) {
    if (error.reason === 'signup_required') {
      location.replace('/auth?' + new URLSearchParams({ next: tourReplayDestination(path, location.search) ?? path, complete: '1' }));
      return;
    }
    if ([401, 403, 404].includes(error.status)) {
      let setupRequired = error.reason === 'admin_two_step_required';
      if (!setupRequired && error.status === 403 && endpoint !== '/api/admin?view=account') {
        try { await request('/api/admin?view=account', 'GET'); }
        catch (gate) { setupRequired = gate.reason === 'admin_two_step_required'; }
      }
      if (setupRequired) {
        mountPage(landing, `<main class="n-root ad-shell"><div class="ad-main">
          <header class="ad-head"><h1>Protect your admin account</h1>
          <p>Turn on two-step sign-in in Settings to open the admin console.</p></header>
          <a class="btn btn-primary" href="/settings#security">Open security settings</a>
        </div></main>`);
        loading.remove();
        return;
      }
      const { renderNotFound } = await import('../screens/notfound.js');
      renderNotFound(landing);
      return;
    }
    data = null;
    failure = error.message || 'The admin console could not load.';
  }
  document.title = screen.title + ' — Ledgerline admin';
  const groups = [['Workspace', NAV.slice(0, 3)], ['Operations', NAV.slice(3, 8)], ['Governance', NAV.slice(8, 10)], ['Account', NAV.slice(10)]];
  const links = groups.map(([group, entries]) => `<div class="ad-nav-group"><strong>${group}</strong>${entries.map(([href, label]) => `<a href="${href}" class="ad-nav-link"${href === path ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('')}</div>`).join('');
  const mobileLinks = groups.map(([group, entries]) => `<div><p class="dash-label">${esc(group)}</p><div class="dash-nav-collapsible">${entries.map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('')}</div></div>`).join('');
  const page = mountPage(landing, `<div class="n-root ad-shell" data-admin-shell>
    <aside class="ad-side">
      <a class="ad-brand" href="/admin">Ledgerline<small>Admin console</small></a>
      <button class="ad-menu-toggle btn btn-secondary" aria-expanded="false" aria-controls="admin-navigation" type="button">Menu</button>
      <nav id="admin-navigation" class="ad-nav" aria-label="Admin">${links}</nav>
    </aside>
    <aside class="dash-sidebar ad-bottom-nav" id="admin-bottom-navigation" aria-label="Admin mobile menu">
      <div class="dash-sidebar-header">
        <a class="dash-brand" href="/admin" aria-label="LedgerLine admin home"><span class="n-out"><svg width="24" height="24" viewBox="0 0 100 100" fill="none" aria-hidden="true"><path d="M12 62h21m34 0h21M50 11v12m0 52v12" stroke="currentColor" stroke-width="6" stroke-linecap="round"/><rect x="39" y="23" width="22" height="52" rx="9" fill="currentColor"/></svg></span></a>
        <button class="btn btn-secondary dash-menu-toggle" type="button" data-dash-menu aria-expanded="false" aria-controls="admin-bottom-navigation">Menu</button>
      </div>
      <nav class="dash-navigation" aria-label="Admin">${mobileLinks}</nav>
    </aside>
    <main class="ad-main">
      <div class="ad-toolbar"><div class="ad-crumb"><a href="/admin">Console</a> / ${esc(screen.title)}</div><div class="ad-toolbar-actions"><a class="btn btn-secondary btn-sm" data-admin-shortcut hidden></a><div class="ad-who" data-account-slot></div></div></div>
      <header class="ad-head"><h1>${esc(screen.title)}</h1><p>${esc(screen.description)}</p></header>
      <p class="ad-status" data-workspace-status role="status"></p>
      ${screen.content}
    </main></div>`);
  const menu = page.querySelector('.ad-menu-toggle');
  menu.addEventListener('click', () => menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') !== 'true')));
  page.querySelector('.ad-side').addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
      menu.setAttribute('aria-expanded', 'false');
      menu.focus();
    }
  });
  bindWorkspaceMenu(page, undefined, {
    mobileOnly: true,
    desktopTarget: () => menu.getClientRects().length ? menu : page.querySelector('.ad-nav-link[aria-current="page"]'),
    scrollTop: behavior => window.scrollTo({ top: 0, behavior }),
  });
  const status = page.querySelector('[data-workspace-status]');
  bindAccountMenu(page,{ name:user.displayName, email:user.email, photoUrl:user.photoURL, section:'admin',
    signOut:()=>signOutCleanly(() => auth.signOut()), destination:'/auth', status });
  // A restored admin page must check the session again after signing out.
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  if (!data) {
    status.textContent = failure;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-secondary';
    retry.textContent = 'Try again';
    retry.onclick = () => location.reload();
    page.querySelector('.ad-main > section')?.remove();
    status.after(retry);
    return;
  }
  const playPlanCelebration = (refresh = false) => {
    void import('../notifications/unlock.js').then(({playPendingPlanCelebration}) =>
      playPendingPlanCelebration({user,request,refresh})).catch(()=>{});
  };
  try {
    paintAdminShortcut(page, user.uid, path);
    await screen.bind(page, {
      data, request, save: (details) => request(endpoint, 'POST', details),
      reload: () => request(endpoint, 'GET'), uid: user.uid, onOwnPlanGrant: () => playPlanCelebration(true),
      identity: { name: user.displayName, email: user.email, photoUrl: user.photoURL },
      saveDisplayName: async (name) => (await import('firebase/auth')).updateProfile(user, { displayName: name }),
      readTwoStepStatus: async () => (await import('../../mfa.js')).twoStepStatus(),
      enableTwoStep: async () => (await import('../../mfa.js')).enrolTotp(),
    });
    bindWorkspaceGuide(page,path,tourRequestFor(user,request));
    // This console is a distinct entry point; do not reuse a stale workspace check.
    playPlanCelebration(true);
  } catch (error) {
    status.textContent = error.message || 'Something went wrong.';
  }
  } finally {
    loading.remove();
  }
}
