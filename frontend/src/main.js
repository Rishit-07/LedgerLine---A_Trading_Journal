import { initUiSounds } from './ui-sounds.js';
import {clubInvitePageHash} from './features/clubs/invite-route.js';
import {eventPageKey} from './features/events/routes.js';
import { applySeo } from './seo.js';
import {subscriptionRedirect} from './features/billing/route.js';
import {initConsent} from './consent.js';
import {communityRedirect,roomPath} from './features/community/routes.js';
import '@fontsource-variable/schibsted-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles/tokens.css';
import './styles/avatar.css';
import './styles/selects.css';
import './styles/landing.css';
import './styles/responsive.css';
import './styles/controls.css';
import './features/notifications/toast.css';
import './styles/microinteractions.css';
import { initMicrointeractions } from './microinteractions.js';
import { installConnectivityNotice, registerOfflinePage } from './connectivity.js';
import { initControls } from './controls.js';
import { initFilePickers } from './components/file-upload.js';
import { initButtonIcons } from './button-icons.js';
import { startErrorCapture } from './diagnostics.js';
import { startSiteAnalytics } from './site-analytics.js';
startErrorCapture();
import './pendulum.css';
import { paintPageTheme } from './pages/shared.js';
import { bindSavedTheme, clearVisitTheme, currentTheme } from './theme-preference.js';
import { bindBrowserThemeColor } from './browser-theme.js';
import './styles/auth.css';
import { animatePageEntry, bindPageNavigation } from './pages/navigation.js';
import { bindPublicAccount } from './pages/public-account.js';

initControls();
initUiSounds();
installConnectivityNotice();
if (import.meta.env.PROD) void registerOfflinePage();
initFilePickers();
const path = location.pathname.replace(/\/$/, '') || '/';
const landingParams = new URLSearchParams(location.search);
if (path !== '/' || location.hash || landingParams.get('intro') === '0' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches) { initButtonIcons(); initMicrointeractions(); }
else {
  // The opening already has labeled controls. Decorate page buttons when the
  // visitor starts navigating instead of scanning the whole document at paint.
  const pending = new AbortController();
  const start = () => {
    pending.abort();
    initButtonIcons();
    initMicrointeractions();
  };
  for (const event of ['pointerdown', 'scroll', 'focusin']) {
    addEventListener(event, start, { passive: true, signal: pending.signal });
  }
}
const marketingPage = ['/', '/about', '/terms', '/privacy', '/cookies', '/legal'].includes(path);
// Public reading does not need authenticated fetch wrappers. On all other
// pages, keep the original MFA → device → App Check installation order.
const accountReady = marketingPage ? Promise.resolve()
  : import('./account-runtime.js').then(({ installAccountRuntime }) => installAccountRuntime());
const withAccount = (module) => Promise.all([accountReady, module]).then(([, loaded]) => loaded);
const appCheckReady = accountReady.then(() => import.meta.env.VITE_APPCHECK_SITE_KEY
  ? import('./app-check.js').then((module) => module.startAppCheck()).catch(() => {}) : undefined);
const landing = document.querySelector('#landing');
const root = document.documentElement;
bindBrowserThemeColor(root, document.querySelector('meta[name="theme-color"]'));
bindSavedTheme(paintPageTheme);
addEventListener('pageshow', (event) => {
  if (event.persisted) paintPageTheme(currentTheme() === 'dark');
});

import { appPages, adminPages } from './routes.js';
initConsent();
bindPageNavigation();

function renderPending(title, message, recovery) {
  const fragment = document.querySelector('#pending-page').content.cloneNode(true);
  const page = fragment.firstElementChild;
  page.querySelector('h1').textContent = title;
  const description = page.querySelector('p');
  if (message) description.textContent = message;
  else if (title === 'Page unavailable') description.hidden = true;
  if (recovery) {
    const button = document.createElement('button');
    button.className = 'btn btn-primary';
    button.type = 'button';
    button.textContent = recovery.label;
    button.addEventListener('click', recovery.run);
    const row = document.createElement('p');
    row.append(button);
    description.after(row);
  }
  document.title = title + ' — Ledgerline';
  (landing.isConnected ? landing : document.querySelector('body > .n-root')).replaceWith(fragment);
  animatePageEntry(page);
  if (recovery) { const heading = page.querySelector('h1'); heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
}

const retryPage = { label: 'Try again', run: () => location.reload() };
const renderLoadError = () => renderPending('Page unavailable', navigator.onLine
  ? 'Reload the page to try again.' : 'You’re offline. Reconnect and try again.', retryPage);

applySeo(path);
const communityDestination=communityRedirect(new URL(location.href));
const subscriptionDestination=subscriptionRedirect(path,location.search,location.hash);
if (!communityDestination && !subscriptionDestination && !['/replay','/ai-reports','/legal'].includes(path)) {
  void appCheckReady.then(() => startSiteAnalytics()).catch(() => {});
}
if(subscriptionDestination){location.replace(subscriptionDestination);}else if(import.meta.env.DEV&&path==='/motion-preview'){import('./pages/motion-preview.js').then(m=>m.preview(landing)).catch(renderLoadError);}else if(path==='/replay'){location.replace('/history');} else if(path==='/ai-reports'){location.replace('/reports'+location.search+location.hash);} else if(communityDestination) {
  location.replace(communityDestination);
} else if (path === '/') {
  // The homepage HTML and sign-in links work before decorative code arrives.
  void import('./landing-start.js').then(({ enhanceLanding }) => enhanceLanding(landing))
    .catch((error) => console.warn('Landing enhancements unavailable', error));
} else if (Object.hasOwn(adminPages, path)) {
  withAccount(import('./features/admin/console.js')).then(({ renderAdminConsole }) => renderAdminConsole(path, landing)).catch(renderLoadError);
} else if (path === '/about') {
  landing.hidden = true;
  import('./pages/about.js').then(({ renderAbout }) => bindPublicAccount(renderAbout(landing), { defer: true })).catch(renderLoadError);
} else if (path.startsWith('/newsletter/')) {
  landing.hidden = true;
  withAccount(import('./features/newsletter/public.js')).then(({ renderNewsletterPublic }) => bindPublicAccount(renderNewsletterPublic(landing, path))).catch(renderLoadError);
} else if (path === '/support') {
  landing.hidden = true;
  withAccount(import('./pages/support.js')).then(({ renderSupport }) => bindPublicAccount(renderSupport(landing))).catch(renderLoadError);
} else if (path === '/terms' || path === '/privacy' || path === '/cookies' || path === '/legal') {
  landing.hidden = true;
  if (path === '/legal') {
    history.replaceState(null, '', '/privacy' + location.hash);
    void appCheckReady.then(() => startSiteAnalytics()).catch(() => {});
  }
  import('./pages/legal.js').then(({ renderLegal }) => bindPublicAccount(renderLegal(landing), { defer: true })).catch(renderLoadError);
} else if (path.startsWith('/p/')) {
  landing.hidden = true;
  withAccount(import('./pages/portfolio-public.js')).then(({ renderPublicPortfolio }) =>
    renderPublicPortfolio(landing, path.slice(3))).catch(renderLoadError);
} else if (path === '/streak/share') {
  landing.hidden = true;
  withAccount(import('./pages/streak-share.js')).then(({ renderSharedStreak }) => renderSharedStreak(landing)).catch(renderLoadError);
} else if (path === '/streak/invite') {
  landing.hidden = true;
  withAccount(import('./pages/streak-invite-page.js')).then(({ renderStreakInvite }) => renderStreakInvite(landing)).catch(renderLoadError);
} else if (path === '/auth' || path === '/onboarding' || Object.hasOwn(appPages, path) || roomPath(path) || eventPageKey(path)) {
  landing.hidden = true;
  withAccount(import('./auth.js'))
    .then(({ renderAccountPage }) => renderAccountPage(path, landing, { ...appPages, ...adminPages }))
    .catch((error) => {
      const status = Number(error?.status) || 0;
      const why = status === 401 ? 'Your sign-in has expired or this device was signed out. Sign in again to continue.'
        : status === 403 ? (error.message || 'This account cannot open that page right now.')
        : status >= 500 ? 'Our server had a problem and may be waking up. Try again in a minute.'
        : status ? (error.message || 'Try again in a moment.')
        : error?.reason === 'offline' ? error.message
        : 'Could not reach the server. Check your connection, then try again.';
      const recovery = status === 401 && path !== '/auth' ? {
        label: 'Sign in again',
        run: async (event) => {
          event.currentTarget.disabled = true;
          const club = clubInvitePageHash(path,location.hash);
          const next = club?'/clubs':path + location.search + location.hash;
          try { const { auth } = await import('./firebase-session.js'); await auth.signOut(); } catch { /* go on to the sign-in page */ }
          clearVisitTheme();
          location.replace('/auth?' + new URLSearchParams({ next }) + club);
        },
      } : retryPage;
      renderPending(path === '/auth' ? 'Sign-in unavailable' : 'Account could not load', why + (status ? ' (code ' + status + ')' : ''), recovery);
    });
} else {
  landing.hidden = true;
  import('./features/screens/notfound.js').then(({ renderNotFound }) => renderNotFound(landing)).catch(() => renderPending('Page not found', 'This page is not in the book. Your journal is untouched.'));
}
