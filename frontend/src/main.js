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
import './styles/selects.css';
import './styles/landing.css';
import './styles/responsive.css';
import './styles/controls.css';
import './styles/microinteractions.css';
import { initMicrointeractions } from './microinteractions.js';
import { installConnectivityNotice, registerOfflinePage } from './connectivity.js';
import { initControls } from './controls.js';
import { initFilePickers } from './components/file-upload.js';
import { initButtonIcons } from './button-icons.js';
import { startErrorCapture } from './diagnostics.js';
import { startSiteAnalytics } from './site-analytics.js';
startErrorCapture();
import { installTwoStep } from './mfa.js';
import { installDeviceSession } from './device-session.js';
import { initLetterPortal } from './letter-portal.js';
import './pendulum.css';
import { initLandingPricing } from './landing-pricing.js';
import { paintPageTheme, togglePageTheme } from './pages/shared.js';
import { clearVisitTheme, currentTheme } from './theme-preference.js';
import { bindBrowserThemeColor } from './browser-theme.js';
import './styles/auth.css';
import { animatePageEntry, bindPageNavigation } from './pages/navigation.js';
import { bindPublicAccount } from './pages/public-account.js';
import { resolveLandingVariant, useBentoHero } from './pages/landing-variant.js';
import { mountEditorialLanding, mountNotebookHero } from './pages/editorial-landing.js';
import { mountPendulumHero } from './pages/pendulum-hero.js';

initControls();
initMicrointeractions();
installConnectivityNotice();
if (import.meta.env.PROD) void registerOfflinePage();
initFilePickers();
initButtonIcons();
installTwoStep();
installDeviceSession();
const appCheckReady = import.meta.env.VITE_APPCHECK_SITE_KEY
  ? import('./app-check.js').then((module) => module.startAppCheck()).catch(() => {}) : Promise.resolve();
const landing = document.querySelector('#landing');
const root = document.documentElement;
bindBrowserThemeColor(root, document.querySelector('meta[name="theme-color"]'));
let themeToggle = document.querySelector('[data-action="toggleTheme"]');

function paintLandingTheme() {
  const dark = root.classList.contains('dark');
  for (const button of [themeToggle, landing.querySelector('[data-letter-theme]')].filter(Boolean)) {
    button.textContent = dark ? 'Light mode' : 'Dark mode';
    button.setAttribute('aria-pressed', String(dark));
  }
}

paintLandingTheme();
root.addEventListener('ledgerline:theme-changed', paintLandingTheme);
addEventListener('pageshow', (event) => {
  if (event.persisted) paintPageTheme(currentTheme() === 'dark');
});

import { appPages, adminPages } from './routes.js';
initConsent();
const path = location.pathname.replace(/\/$/, '') || '/';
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
  void appCheckReady.then(() => startSiteAnalytics());
}
if(subscriptionDestination){location.replace(subscriptionDestination);}else if(import.meta.env.DEV&&path==='/motion-preview'){import('./pages/motion-preview.js').then(m=>m.preview(landing)).catch(renderLoadError);}else if(path==='/replay'){location.replace('/history');} else if(path==='/ai-reports'){location.replace('/reports'+location.search+location.hash);} else if(communityDestination) {
  location.replace(communityDestination);
} else if (path === '/') {
  let smoothScroll;
  const variant = resolveLandingVariant(location.search);
  const editorial = variant === 'editorial' && mountEditorialLanding(landing);
  const landingParams = new URLSearchParams(location.search);
  const usePendulumOpening = variant === 'notebook' && landingParams.get('hero') !== 'notebook';
  if (variant === 'notebook') mountNotebookHero(landing, { classicChapters: usePendulumOpening, bento: useBentoHero(location.search) });
  const pendulumHero = usePendulumOpening && mountPendulumHero(landing);
  if (editorial) {
    themeToggle = landing.querySelector('[data-action="toggleTheme"]');
    paintLandingTheme();
  }
  for(const link of landing.querySelectorAll('a[href^="/billing"]')){
    const target=new URL(link.href);
    const subscription=subscriptionRedirect(target.pathname,target.search,target.hash);
    if(subscription)link.href=subscription;
    if(link.textContent.trim()==='Open Billing')link.textContent='Open Subscriptions';
  }
  void fetch('/api/health').catch(() => {});
  animatePageEntry(landing);
  bindPublicAccount(landing);
  const toggleLandingTheme = togglePageTheme;
  themeToggle.addEventListener('click', toggleLandingTheme);

  const questions = [...document.querySelectorAll('.lp-faq button')];
  questions.forEach((button) =>
    button.addEventListener('click', () => {
      const open = button.getAttribute('aria-expanded') === 'false';
      questions.forEach((question) => {
        const expanded = question === button && open;
        question.setAttribute('aria-expanded', String(expanded));
        document.getElementById(question.getAttribute('aria-controls')).hidden = !expanded;
      });
    }),
  );

  initLandingPricing();
  if ((editorial || pendulumHero) && location.hash.length > 1) {
    try {
      const id = decodeURIComponent(location.hash.slice(1));
      document.getElementById(pendulumHero && id === 'lp-hero' ? 'trade-book' : id)
        ?.scrollIntoView({ behavior: 'instant', block: 'start' });
    } catch { /* malformed fragment */ }
  }
  if (editorial && new URLSearchParams(location.search).get('intro') !== '0') {
    initLetterPortal(landing, null, toggleLandingTheme);
    paintLandingTheme();
  }
  if (!editorial) {
    if (variant !== 'notebook' || landingParams.get('intro') !== '0') {
      initLetterPortal(landing, { scrollTo(target, options) {
        if (smoothScroll) smoothScroll.scrollTo(target, options);
        else window.scrollTo({top:target,behavior:'instant'});
      } }, toggleLandingTheme);
    }
    paintLandingTheme();
    void import('./classic-landing.js').then(({ initClassicLanding }) => {
      smoothScroll = initClassicLanding(landing, { bindPendulum: !pendulumHero });
    }).catch((error) => console.warn('Classic landing enhancements unavailable', error));
  }
} else if (Object.hasOwn(adminPages, path)) {
  import('./features/admin/console.js').then(({ renderAdminConsole }) => renderAdminConsole(path, landing)).catch(renderLoadError);
} else if (path === '/about') {
  landing.hidden = true;
  import('./pages/about.js').then(({ renderAbout }) => bindPublicAccount(renderAbout(landing))).catch(renderLoadError);
} else if (path.startsWith('/newsletter/')) {
  landing.hidden = true;
  import('./features/newsletter/public.js').then(({ renderNewsletterPublic }) => bindPublicAccount(renderNewsletterPublic(landing, path))).catch(renderLoadError);
} else if (path === '/support') {
  landing.hidden = true;
  import('./pages/support.js').then(({ renderSupport }) => bindPublicAccount(renderSupport(landing))).catch(renderLoadError);
} else if (path === '/terms' || path === '/privacy' || path === '/cookies' || path === '/legal') {
  landing.hidden = true;
  if (path === '/legal') {
    history.replaceState(null, '', '/privacy' + location.hash);
    void appCheckReady.then(() => startSiteAnalytics());
  }
  import('./pages/legal.js').then(({ renderLegal }) => bindPublicAccount(renderLegal(landing))).catch(renderLoadError);
} else if (path.startsWith('/p/')) {
  landing.hidden = true;
  import('./pages/portfolio-public.js').then(({ renderPublicPortfolio }) =>
    renderPublicPortfolio(landing, path.slice(3))).catch(renderLoadError);
} else if (path === '/streak/share') {
  landing.hidden = true;
  import('./pages/streak-share.js').then(({ renderSharedStreak }) => renderSharedStreak(landing)).catch(renderLoadError);
} else if (path === '/streak/invite') {
  landing.hidden = true;
  import('./pages/streak-invite-page.js').then(({ renderStreakInvite }) => renderStreakInvite(landing)).catch(renderLoadError);
} else if (path === '/auth' || path === '/onboarding' || Object.hasOwn(appPages, path) || roomPath(path) || eventPageKey(path)) {
  if (path === '/auth') void fetch('/api/health').catch(() => {});
  landing.hidden = true;
  import('./auth.js')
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
