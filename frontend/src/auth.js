import { playMilestoneSound, playUiSound, tradeSound } from './ui-sounds.js';
import { responseHaptics } from './haptics.js';
import { authEmail, hasExistingAccount, passwordProblem } from './auth-input.js';
import { isConstrainedConnection } from './network-quality.js';
import { offlineError } from './connectivity.js';
import { showUpgradeNudge } from './components/upgrade-nudge.js';
import { workspaceMorphPath } from './pages/workspace-soft-path.js';
import { tourReplayDestination, tourRequestFor } from './tour-replay.js';
import {subscriptionsPath,subscriptionNext} from './features/billing/route.js';
import {planCelebrationSessionKey} from './features/billing/celebration-flow.js';
import {completedPlanPromptMoment,recordPlanPromptActivity} from './features/billing/plan-prompt-activity.js';
import {clubInviteDestination,clubInvitePageHash} from './features/clubs/invite-route.js';
import {mentorInvitePath,mentorInviteToken,mentorInviteHash,mentorInviteDestination,
  rememberMentorVerification,resumeMentorVerification,clearMentorVerification} from './features/mentorship/invite-route.js';
import {avatarUrl} from './pages/profile-picture.js';
import {
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth } from './firebase-session.js';
import { signOutCleanly } from './mfa.js';
import { passkeysAvailable, signInWithPasskey } from './passkeys.js';
import { streakInviteCode, streakInvitePath } from './streak-invite.js';
import { mountPage, bindPageTheme } from './pages/shared.js';
import { animatePageEntry } from './pages/navigation.js';
import { mountAuthParticles } from './pages/sign-in-particles.js';
import { renderEmailVerification } from './pages/email-verification.js';
import signInMarkup from './pages/sign-in.html?raw';
import { clearSignup, pendingSignup, rememberSignup, signupAcceptance, signupDisclosure } from './pages/signup-disclosure.js';
import { showWelcome } from './pages/welcome.js';
import { rememberNewAccount } from './two-step-welcome-state.js';
import { roomPath } from './features/community/routes.js';
import { eventPageKey } from './features/events/routes.js';
import { adminPages } from './routes.js';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import './pages/sign-in-layout.css';
import './pages/sign-in-portal.css';

const errors = {
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/email-already-in-use': 'This email already has an account. Sign in instead.',
  'auth/invalid-credential': 'Check your email and password and try again.',
  'auth/wrong-password': 'Check your email and password and try again.',
  'auth/user-not-found': 'Check your email and password and try again.',
  'auth/weak-password': 'Choose a stronger password.',
  'auth/password-does-not-meet-requirements': 'Choose a password that meets the account requirements.',
  'auth/popup-blocked': 'Allow pop-ups for Ledgerline and try again.',
  'auth/popup-closed-by-user': 'Google sign-in was canceled.',
  'auth/account-exists-with-different-credential': 'Sign in using the method you used to create this account.',
  'auth/unauthorized-domain': 'Google sign-in is unavailable at this address.',
  'auth/network-request-failed': 'Check your connection and try again.',
  'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
};

const errorFields = {
  'auth/invalid-email': ['email'],
  'auth/email-already-in-use': ['email'],
  'auth/wrong-password': ['email', 'password'],
  'auth/weak-password': ['password'],
  'auth/password-does-not-meet-requirements': ['password'],
  'auth/invalid-credential': ['email', 'password'],
  'auth/user-not-found': ['email', 'password'],
};

const signInPath = (next) => {
  const club = clubInviteDestination(next);
  const mentor = mentorInviteDestination(next);
  return '/auth?' + new URLSearchParams({ next: club ? '/clubs' : mentor ? mentorInvitePath : next }) +
    (club?.slice('/clubs'.length) ?? mentor?.slice(mentorInvitePath.length) ?? '');
};

function verifyEmail(page, user, next, sendAutomatically) {
  const mentor = mentorInviteDestination(next);
  if (mentor) rememberMentorVerification(user.uid, mentor);
  renderEmailVerification(page, auth, user, {
    authPath: signInPath(next),
    verificationReturnPath: clubInviteDestination(next) ? signInPath('/clubs') : mentor ? signInPath(mentorInvitePath) : undefined,
    sendAutomatically,
    onVerified: (verificationPage) => void enterVerified(verificationPage, user, next),
  });
}

function renderSignIn(landing, next, startWithSignup = false) {
  const page = mountPage(landing, signInMarkup);
  bindPageTheme(page);
  const form = page.querySelector('form');
  const password = form.elements.password;
  const passwordToggle = form.querySelector('.au-password-toggle');
  form.querySelector('[data-signup-disclosure]').innerHTML = signupDisclosure;
  const { adult, consent } = form.elements;
  const displayName = form.elements.displayName;
  const google = page.querySelector('[data-google]');
  const passkey = page.querySelector('[data-passkey]');
  const modes = [...page.querySelectorAll('[data-auth-mode]')];
  const heading = page.querySelector('#auth-title');
  const emailPanel = form.querySelector('[data-email-panel]');
  const emailToggle = form.querySelector('[data-email-toggle]');
  const message = form.querySelector('.auth-message');
  const feedback = message.parentElement;
  const submitButton = form.querySelector('button[type="submit"]');
  const fields = [form.elements.email, password, displayName, adult, consent];
  const resetPassword = form.querySelector('[data-reset-password]');
  const recovery = page.querySelector('[data-auth-recovery]');
  const actions = [emailToggle, resetPassword, recovery, submitButton, google, passkey, ...modes];
  const setParticleMode = mountAuthParticles(page, { constrained:isConstrainedConnection() });
  const meter = form.querySelector('[data-meter]');
  const segments = [...form.querySelectorAll('.au-seg2')];
  let creating = startWithSignup;
  let emailExpanded = false;
  let submitting = false;
  let accepted = false;
  let editVersion = 0;

  function setPasswordVisibility(visible) {
    const start = password.selectionStart;
    const end = password.selectionEnd;
    password.type = visible ? 'text' : 'password';
    if (document.activeElement === password && start !== null && end !== null) {
      password.setSelectionRange(start, end);
    }
    const label = visible ? 'Hide password' : 'Show password';
    passwordToggle.setAttribute('aria-label', label);
    passwordToggle.title = label;
  }

  passwordToggle.addEventListener('pointerdown', (event) => {
    if (document.activeElement === password) event.preventDefault();
  });
  passwordToggle.addEventListener('click', () => setPasswordVisibility(password.type === 'password'));

  function clearField(field) {
    field.removeAttribute('aria-invalid');
    if (field === password && creating) field.setAttribute('aria-describedby', 'auth-password-hint');
    else field.removeAttribute('aria-describedby');
    field.closest('.n-field')?.classList.remove('au-field-error');
  }

  function clearFeedback() {
    feedback.hidden = recovery.hidden = true;
    message.textContent = '';
    fields.forEach(clearField);
  }

  function showFeedback(text, { names = [], recover = false, anchor = submitButton, field = false, info = false } = {}) {
    clearFeedback();
    const inputs = names.map((name) => form.elements.namedItem(name)).filter(Boolean);
    const first = inputs[0];
    const wrapper = first?.closest('.n-field, label');
    (field && wrapper ? wrapper : anchor).after(feedback);
    feedback.dataset.tone = info ? 'info' : 'error';
    feedback.hidden = false;
    recovery.hidden = !recover;
    message.textContent = text;
    for (const input of inputs) {
      const shell = input.closest('.n-field');
      if (shell) {
        void shell.offsetWidth;
        shell.classList.add('au-field-error');
      }
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', (input === password && creating ? 'auth-password-hint ' : '') + message.id);
    }
    (field && first ? first : message).focus({ preventScroll: true });
    feedback.scrollIntoView({ block: 'nearest' });
  }

  const showError = (text, names) => showFeedback(text, { names, field: true });
  const consentProblem = (field) => field === adult
    ? 'Confirm that you are 18 or older to create an account.'
    : 'Accept the Terms and acknowledge the Privacy Policy to create an account.';
  function checkConsent() {
    const missing = [adult, consent].find((input) => !input.checked);
    if (missing) showError(consentProblem(missing), [missing.name]);
    return !missing;
  }

  function updateMeter() {
    const value = password.value;
    const strength = value.trim().length
      ? Math.max(
          1,
          Number(value.length >= 8) +
            Number(/[a-z]/.test(value) && /[A-Z]/.test(value)) +
            Number(/\d/.test(value)) +
            Number(/[^a-z\d]/i.test(value)),
        )
      : 0;
    segments.forEach((segment, index) => segment.classList.toggle('on' + index, index < strength));
    meter.textContent = ['STRENGTH', 'WEAK', 'FAIR', 'GOOD', 'STRONG'][strength];
  }

  function paintEmailPanel() {
    const open = creating || emailExpanded;
    emailPanel.hidden = !open;
    form.elements.email.disabled = password.disabled = !open;
    displayName.disabled = !creating;
    emailToggle.setAttribute('aria-expanded',String(open));
    emailToggle.hidden = open;
    form.toggleAttribute('data-email-open',open);
  }

  function updateMode() {
    page.dataset.authView = creating ? 'signup' : 'signin';
    setParticleMode(page.dataset.authView);
    document.title = (creating ? 'Create an account' : 'Sign in') + ' — Ledgerline';
    page.querySelectorAll('[data-signup-only], [data-signup-copy]').forEach((el) => {
      el.hidden = !creating;
    });
    page.querySelectorAll('[data-signin-copy]').forEach((el) => {
      el.hidden = creating;
    });
    for (const button of modes) button.setAttribute('aria-pressed',String((button.dataset.authMode==='signup')===creating));
    password.autocomplete = creating ? 'new-password' : 'current-password';
    password.placeholder = creating ? 'At least 10 characters' : 'Your password';
    paintEmailPanel();
    adult.required = consent.required = creating;
    if (!creating) adult.checked = consent.checked = false;
    displayName.required = creating;
    if (creating) password.minLength = 10;
    else password.removeAttribute('minlength');
    clearFeedback();
    updateMeter();
  }

  resetPassword.addEventListener('click', async () => {
    if (creating || submitting || accepted) return;
    const email = form.elements.email;
    const address = authEmail(email.value, email.validity.valid);
    if (!address) return showError('Enter your email address to receive a reset link.', ['email']);
    submitting = true;
    actions.forEach(control => { control.disabled = true; });
    clearFeedback();
    const submittedVersion = editVersion;
    const resetFeedback = (text, info) => {
      if (submittedVersion === editVersion && page.isConnected) showFeedback(text, { anchor: resetPassword, info });
    };
    const confirmation = 'If this address can receive a password reset, check your inbox and spam folder for the link.';
    try {
      await sendPasswordResetEmail(auth, address);
      resetFeedback(confirmation, true);
    } catch (error) {
      if (error.code === 'auth/user-not-found') resetFeedback(confirmation, true);
      else resetFeedback(errors[error.code] ?? 'Unable to send a reset link right now. Please try again.', false);
    } finally {
      submitting = false;
      actions.forEach(control => { control.disabled = false; });
    }
  });

  async function authenticate(action, anchor = submitButton) {
    if (submitting || accepted) return;
    submitting = true;
    const submittedVersion = editVersion;
    const confirmedSignup = creating && adult.checked && consent.checked;
    clearFeedback();
    actions.forEach((control) => {
      control.disabled = true;
    });
    form.setAttribute('aria-busy', 'true');
    try {
      const credential = await action();
      const { user } = credential;
      if (confirmedSignup) rememberSignup(user.uid);
      const isNewUser = getAdditionalUserInfo(credential)?.isNewUser === true;
      accepted = true;
      if (user.emailVerified !== true) {
        verifyEmail(page, user, next, isNewUser);
        return;
      }
      await enterVerified(page, user, next);
    } catch (error) {
      if(error?.code==='auth/user-disabled'){await showRestriction(null,{kind:'legacy'});return;}
      if (submittedVersion === editVersion && page.isConnected) {
        showFeedback(error?.passkeyMessage ?? errors[error.code] ?? (creating ? 'Unable to create your account right now. Please try again.' : 'Unable to sign in right now. Please try again.'), {
          names: errorFields[error.code], recover: creating && hasExistingAccount(error.code), anchor,
        });
      }
    } finally {
      submitting = false;
      form.removeAttribute('aria-busy');
      if (!accepted)
        actions.forEach((control) => {
          control.disabled = false;
        });
    }
  }

  function changeMode(next) {
    if (submitting || accepted || creating === next) return;
    creating = next;
    emailExpanded = false;
    password.value = '';
    setPasswordVisibility(false);
    updateMode();
    heading.focus();
  }
  for (const button of modes) button.addEventListener('click',()=>changeMode(button.dataset.authMode==='signup'));
  emailToggle.addEventListener('click', () => {
    if (submitting || accepted) return;
    emailExpanded = true;
    paintEmailPanel();
    form.elements.email.focus();
  });
  recovery.addEventListener('click', () => {
    if (submitting || accepted || !creating) return;
    changeMode(false);
    emailToggle.click();
    password.focus();
  });
  form.addEventListener('input', (event) => {
    if (!fields.includes(event.target)) return;
    editVersion += 1;
    if (event.target === password) updateMeter();
    if (!feedback.hidden) clearFeedback();
  });
  form.addEventListener(
    'invalid',
    (event) => {
      const field = event.target;
      if (!fields.includes(field)) return;
      event.preventDefault();
      const first = [...form.elements].find((element) => element.willValidate && !element.validity.valid);
      if (first !== field) return;
      const text =
        field.name === 'email'
          ? 'Enter a valid email address.'
          : field.name === 'password'
            ? field.validity.tooShort
              ? 'Choose a password with at least 10 characters.'
              : 'Enter your password.'
            : field === displayName ? 'Enter your name to create an account.' : consentProblem(field);
      showError(text, [field.name]);
    },
    true,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submitting || accepted || emailPanel.hidden) return;
    const emailField = form.elements.email;
    const email = authEmail(emailField.value, emailField.validity.valid);
    if (!email) {
      showError('Enter a valid email address.', ['email']);
      return;
    }
    const secret = password.value;
    const invalidPassword = passwordProblem(secret, creating);
    if (invalidPassword) {
      showError(invalidPassword, ['password']);
      return;
    }
    if (!creating) {
      void authenticate(() => signInWithEmailAndPassword(auth, email, secret));
      return;
    }
    if (!checkConsent()) return;
    const name = displayName.value.trim();
    if (!name) {
      showError('Enter your name to create an account.', ['displayName']);
      return;
    }
    void authenticate(async () => {
      const result = await createUserWithEmailAndPassword(auth, email, secret);
      await updateProfile(result.user, { displayName: name }).catch(() => {
        // Profile naming is optional after account creation.
      });
      return result;
    });
  });
  google.addEventListener('click', () => {
    if (creating && !checkConsent()) return;
    void authenticate(() => signInWithPopup(auth, new GoogleAuthProvider()), google);
  });
  // The passkey button appears only when this browser can use passkeys and the server has them on.
  void passkeysAvailable().then((ready) => { if (ready && page.isConnected) passkey.hidden = false; });
  passkey.addEventListener('click', () => {
    if (creating) return;
    void authenticate(() => signInWithPasskey(), passkey);
  });
  updateMode();
}

function showRestriction(user,notice) {
  if(location.pathname==='/support')return Promise.resolve();
  return import('./pages/account-restriction-card.js').then(({openAccountRestriction})=>openAccountRestriction(notice,{
    uid:user?.uid,leave:()=>signOutCleanly(()=>signOut(auth)),
  })).catch(()=>{});
}

export async function authenticatedRequest(user, path, method, body) {
  if (navigator.onLine === false) throw offlineError();
  const token = await user.getIdToken().catch(async error => {
    if (error?.code === 'auth/user-disabled') {
      await showRestriction(user,{kind:'legacy'});
      throw Object.assign(error,{reason:'account_restricted',status:403});
    }
    if (navigator.onLine === false) throw offlineError();
    throw error;
  });
  if (navigator.onLine === false) throw offlineError();
  const headers = { Authorization: 'Bearer ' + token };
  if (body) headers['Content-Type'] = 'application/json';
  const boundedReview = method==='POST' && (path==='/api/ai/report' ||
    path==='/api/workspace?page=replay' && body?.action==='ai-review');
  const backupDownload = method === 'GET' && path === '/api/account/export?format=zip';
  const chatDownload = method === 'GET' && /^\/api\/chat\?id=[0-9a-f-]{36}&export=zip$/i.test(path);
  const response = await fetch(path, {
    method, headers,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(backupDownload || chatDownload ? 180000 : boundedReview ? 22000 : method === 'POST' && path === '/api/workspace?page=coach' ? 40000 : 45000),
  }).catch(error => {
    if (navigator.onLine === false) throw offlineError({ attemptedWrite: method !== 'GET' });
    throw error;
  });
  if ((backupDownload || chatDownload) && response.ok) {
    if (response.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/zip') {
      throw new Error(chatDownload ? 'Chat export is not available from the server yet.' : 'Screenshot backups aren’t available from the server yet. Nothing was cleared.');
    }
    return response.blob();
  }
  const data = await response.json().catch(error => {
    if (navigator.onLine === false) throw offlineError({ attemptedWrite: method !== 'GET' });
    return {};
  });
  if (!response.ok) {
    const error = Object.assign(new Error(data.error ?? 'Account unavailable'), { status: response.status, reason: data.reason, plan: data.plan, feature: data.feature, problems: data.problems });
    if (data.reason === 'account_restricted' && data.notice) await showRestriction(user,data.notice);
    // A plan limit is the one error that deserves a notification of its own, in every screen that uses AI.
    if (['limit', 'tokens', 'plan'].includes(data.reason)) showUpgradeNudge({ reason: data.reason, plan: data.plan ?? 'free', message: error.message });
    throw error;
  }
  responseHaptics(user.uid, path, method, body, data);
  const promptMoment=completedPlanPromptMoment(path,method,body,data);
  if(promptMoment)recordPlanPromptActivity(user.uid,promptMoment);
  const sound = tradeSound(path, method, body, data);
  if (sound === 'tradeSaved') void playUiSound(sound);
  if (sound === 'milestone') playMilestoneSound(user.uid, data.streak.milestoneHaptic.key);
  if (method === 'POST' && /^\/api\/streak\/(rest-day|review|journal\/(note|rules|review))$/.test(path)) {
    const milestone = data.streak?.milestoneHaptic ?? data.milestoneHaptic;
    if (milestone) playMilestoneSound(user.uid, milestone.key);
  }
  if (path === '/api/rewards') {
    if (method === 'POST' && body?.action === 'claim' && data.claimed === true) playMilestoneSound(user.uid, 'claim:' + body.id);
    if (method === 'GET' && Array.isArray(data.newlyUnlocked)) {
      for (const id of data.newlyUnlocked) playMilestoneSound(user.uid, 'unlock:' + id);
    }
  }
  return data;
}

function requestAccount(user, onWaking, acceptance = pendingSignup(user.uid)) {
  const load = () => authenticatedRequest(user, '/api/account', 'PUT', acceptance)
    .then((account) => { rememberNewAccount(user.uid, account); clearSignup(user.uid); return account; });
  // A sleeping free host needs up to a minute to wake: retry server errors and timeouts a few times.
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  return load().catch(async (first) => {
    let error = first;
    for (const delay of [2500, 5000, 7500, 10000, 12000, 15000]) {
      if (error.reason === 'offline' || error.status && error.status < 500) throw error;
      onWaking?.();
      await wait(delay);
      try { return await load(); } catch (next) { error = next; }
    }
    console.error('Account could not load (' + (error.status ?? error.name ?? 'no response') + (error.reason ? ', ' + error.reason : '') + ').');
    throw error;
  });
}

function renderSignupConfirmation(previous, user, next) {
  document.title = 'Finish setting up your account | Ledgerline';
  const page = mountPage(previous, `
    <main class="n-root auth-page pending-page verification-page">
      <div class="n-out">
        <a href="/">Ledgerline</a>
        <h1 tabindex="-1">Finish setting up your account</h1>
        <p>Ledgerline is for adults. Confirm the details below to open your journal.</p>
        <form>
          ${signupDisclosure}
          <div class="verification-actions">
            <button type="submit" class="btn btn-primary">Create my account</button>
            <button type="button" class="btn btn-secondary" data-leave>Sign out</button>
          </div>
          <p class="verification-status" role="status"></p>
        </form>
      </div>
    </main>`);
  page.querySelector('h1').focus({ preventScroll: true });
  const form = page.querySelector('form');
  const status = form.querySelector('[role="status"]');
  const buttons = [...form.querySelectorAll('button')];
  const setBusy = (busy) => buttons.forEach((button) => { button.disabled = busy; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (buttons[0].disabled || !form.elements.adult.checked || !form.elements.consent.checked) return;
    setBusy(true);
    status.textContent = 'Creating your account…';
    try {
      await requestAccount(user, () => { status.textContent = 'Waking up the server…'; }, signupAcceptance);
      location.replace(next);
    } catch (error) {
      status.textContent = error.reason === 'signup_required'
        ? 'Reload this page to get the latest signup notice, then try again.'
        : 'We couldn’t create your account right now. Please try again.';
      setBusy(false);
    }
  });
  form.querySelector('[data-leave]').addEventListener('click', async () => {
    setBusy(true);
    try {
      await signOutCleanly(() => signOut(auth));
      clearSignup(user.uid);
      location.replace('/auth');
    } catch {
      status.textContent = 'We couldn’t sign you out. Please try again.';
      setBusy(false);
    }
  });
}

async function enterVerified(page, user, next) {
  const account = await requestAccount(user).catch((error) => {
    if (['signup_required','account_restricted'].includes(error.reason)) return error;
    // Keep existing MFA/device recovery and network retry behavior on the destination.
    return null;
  });
  if (account?.reason === 'account_restricted') return;
  if (account?.reason === 'signup_required') {
    renderSignupConfirmation(page, user, next);
    return;
  }
  const invite = next.startsWith('/dashboard?') ? streakInviteCode(next.slice('/dashboard'.length)) : '';
  const subscription=subscriptionNext(next);
  const club=clubInviteDestination(next);
  const mentor=mentorInviteDestination(next);
  const replay = tourReplayDestination('/dashboard', next.split('?')[1]);
  const adminNext = tourReplayDestination('/admin', next.split('?')[1]) ?? '/admin';
  const destination = account?.admin === true ? adminNext : account?.onboardingCompleted === false
    ? (club?'/onboarding'+club.slice('/clubs'.length):mentor?'/onboarding'+mentor.slice(mentorInvitePath.length):subscription?'/onboarding?'+new URLSearchParams({next:subscription}):replay?'/onboarding?'+new URLSearchParams({next:replay}):streakInvitePath('/onboarding',invite)) : (subscription??next);
  try { sessionStorage.removeItem(planCelebrationSessionKey(user.uid)); } catch {}
  showWelcome(page, { displayName: account?.displayName || user.displayName }, destination);
}

function playPlanUpdate(account,user,request,opening=Promise.resolve()) {
  if(!['pro','mentor'].includes(account.plan))return;
  void opening.then(()=>import('./features/notifications/unlock.js')).then(({playPendingPlanCelebration})=>playPendingPlanCelebration({user,request})).catch(()=>{});
}

export async function renderAccountPage(path, landing, appPages) {
  if (path === '/journal' && location.hash === '#streak') {
    location.replace('/dashboard#streak');
    return;
  }
  await auth.authStateReady();
  const user = auth.currentUser;
  if (path === '/auth') {
    if (!isConstrainedConnection()) {
      const extras = () => {
        if (document.visibilityState === 'hidden' || !navigator.onLine) return;
        void fetch('/api/health', { signal: AbortSignal.timeout(7000) }).catch(() => {});
        void import('./features/ledger-bot/index.js').then(({ startWelcome }) => startWelcome()).catch(() => {});
      };
      setTimeout(extras, 2500);
    }
    const parameters = new URLSearchParams(location.search);
    const destination = parameters.get('next');
    const invite = destination?.startsWith('/dashboard?') ? streakInviteCode(destination.slice('/dashboard'.length)) : '';
    const club = destination==='/clubs'?clubInvitePageHash(destination,location.hash):'';
    const mentor = destination === mentorInvitePath
      ? mentorInviteDestination(mentorInvitePath + location.hash) ?? resumeMentorVerification(user?.uid)
      : null;
    const [nextPath, nextQuery] = (destination ?? '').split('?', 2);
    const next = mentor ?? (club?'/clubs'+club:tourReplayDestination(nextPath, nextQuery) ?? subscriptionNext(destination) ?? (Object.hasOwn(appPages,destination)||Object.hasOwn(adminPages,destination)||roomPath(destination)||eventPageKey(nextPath)||destination==='/dashboard#streak'
      ? destination : streakInvitePath('/dashboard',invite)));
    if (user?.emailVerified === true && parameters.get('complete') === '1') await enterVerified(landing, user, next);
    else if (user?.emailVerified === true) location.replace(next);
    else if (user) verifyEmail(landing, user, next, false);
    else renderSignIn(landing, next, parameters.get('mode') === 'signup');
    return;
  }

  const invite = ['/dashboard', '/onboarding'].includes(path) ? streakInviteCode(location.search) : '';
  const setupNext=path==='/onboarding'?new URLSearchParams(location.search).get('next'):null;
  const setupReplay = setupNext?.startsWith('/dashboard?') ? tourReplayDestination('/dashboard', setupNext.split('?')[1]) : null;
  const club = clubInvitePageHash(path,location.hash);
  const mentorHash = [mentorInvitePath, '/onboarding'].includes(path)
    ? mentorInviteHash(mentorInviteToken(path === mentorInvitePath ? location.search : '',location.hash))
    : '';
  const mentor = mentorHash ? mentorInvitePath + mentorHash : null;
  const dashboardDestination=mentor??(club?'/clubs'+club:null)??setupReplay??subscriptionNext(setupNext)??(['billing','subscriptions'].includes(setupNext)?subscriptionsPath:streakInvitePath('/dashboard',invite));
  const requestedSubscription=path===subscriptionsPath?subscriptionNext(path+location.search+location.hash):null;
  if (user?.emailVerified !== true) {
    const next = mentor ?? tourReplayDestination(path, location.search) ?? requestedSubscription ?? (invite ? dashboardDestination : path === '/dashboard' && location.hash === '#streak' ? '/dashboard#streak' : path);
    location.replace(signInPath(club?'/clubs'+club:next));
    return;
  }

  let wakingNotice = null;
  const account = await requestAccount(user, () => {
    if (wakingNotice) return;
    wakingNotice = document.createElement('div');
    wakingNotice.className = 'n-root';
    wakingNotice.setAttribute('role', 'status');
    wakingNotice.innerHTML = '<main class="auth-shell"><div class="auth-card"><h1>Opening your journal</h1><p class="auth-lead">Waking up the server, just a moment…</p></div></main>';
    document.body.append(wakingNotice);
  }).catch((error) => {
    if (['signup_required','account_restricted'].includes(error.reason)) return error;
    throw error;
  }).finally(() => { wakingNotice?.remove(); });
  if (account.reason === 'account_restricted') return;
  if (account.reason === 'signup_required') {
    renderSignupConfirmation(landing, user, location.pathname + location.search + location.hash);
    return;
  }
  // The admin account lives in the admin console, not in the trading app.
  if (account.admin === true) {
    location.replace(tourReplayDestination('/admin', location.search) ?? '/admin');
    return;
  }
  if (path === '/onboarding') {
    if (account.onboardingCompleted) {
      location.replace(dashboardDestination);
      return;
    }
    const { renderOnboarding } = await import('./pages/onboarding.js');
    const initial = await authenticatedRequest(user, '/api/onboarding', 'GET');
    if (initial.completedAt) location.replace(dashboardDestination);
    else {
      renderOnboarding(landing, {
        initial, user, auth, email: user.email, destination: dashboardDestination,
        save: (data) => authenticatedRequest(user, '/api/onboarding', 'PUT', data),
        signOut: () => signOutCleanly(() => signOut(auth)),
      });
      playPlanUpdate(account,user,(route,method,body)=>authenticatedRequest(user,route,method,body));
    }
    return;
  }
  if (!account.onboardingCompleted) {
    const afterSetup = requestedSubscription ?? tourReplayDestination(path, location.search);
    location.replace(mentor?'/onboarding'+mentorHash:club?'/onboarding'+club:afterSetup?'/onboarding?'+new URLSearchParams({next:afterSetup}):streakInvitePath('/onboarding',invite));
    return;
  }


  const request = tourRequestFor(user, (route, method, body) => authenticatedRequest(user, route, method, body));
  // Once per browser session, over the page while it loads: the opening screen with real counts.
  let opening=Promise.resolve();
  try { if (!sessionStorage.getItem('ledgerline-opened')) opening=import('./features/screens/opening.js').then(({showOpening})=>showOpening(request)).catch(()=>{}); } catch { /* storage blocked: skip it */ }
  if(account.moderation?.kind==='block')void opening.then(()=>showRestriction(user,account.moderation));
  const startsSoftNavigation = workspaceMorphPath(new URL(location.href), location.origin) === path;
  const startMascot = (route, signal) => {
    void import('./features/ledger-bot/index.js')
      .then(({ startLedgerBot }) => { if (!signal?.aborted) return startLedgerBot({ request, path:route, signal }); })
      .catch(() => {});
  };
  if (!startsSoftNavigation) startMascot(path);
  void import('./features/notifications/store.js').then(({ startNotifications }) => { startNotifications(user); return import('./features/notifications/bell.js'); }).then(({ installBell }) => installBell()).catch(() => {});
  if(roomPath(path)){
    const [,section,id]=path.split('/');
    if(section==='community'){
      const {destination}=await request('/api/group-link?id='+id,'GET');
      location.replace(destination);
      return;
    }
    path='/'+section;
  }
  if (startsSoftNavigation) {
    const { startWorkspaceSoftNavigation } = await import('./pages/workspace-soft-nav.js');
    await startWorkspaceSoftNavigation(landing, { path, request, uid:user.uid, name:account.displayName || user.displayName,
      email:user.email, plan:account.plan, planActiveUntil:account.planActiveUntil, photoUrl:avatarUrl(account.avatar)||user.photoURL,
      signOut: () => signOutCleanly(() => signOut(auth)), onRoute:startMascot });
    playPlanUpdate(account,user,request,opening);
    addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
    return;
  }
  if ([subscriptionsPath,'/rewards','/streak','/messages','/history','/plan','/mentor-verification','/tickets','/mentorship','/mentor/join','/notifications','/mistake','/sizing','/forecast','/reports','/portfolio','/clubs','/people','/spaces','/coach','/calendar'].includes(path) || eventPageKey(path)) {
    if (path === mentorInvitePath && mentor) clearMentorVerification(user.uid);
    const options = { path, request, uid:user.uid, name:account.displayName || user.displayName, email:user.email, plan:account.plan,
      photoUrl:avatarUrl(account.avatar)||user.photoURL, signOut: () => signOutCleanly(() => signOut(auth)) };
    const { renderWorkspace } = await import('./pages/workspace.js');
    await renderWorkspace(landing, options);
    playPlanUpdate(account,user,request,opening);
    addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
    return;
  }

  if (['/journal', '/profile', '/badges', '/settings'].includes(path)) {
    const { renderStreakPage } = await import('./pages/streak-pages.js');
    await renderStreakPage(landing, { path, request, uid:user.uid, name: account.displayName || user.displayName, email:user.email, plan:account.plan, photoUrl:avatarUrl(account.avatar)||user.photoURL, signOut: () => signOutCleanly(() => signOut(auth)) });
    playPlanUpdate(account,user,request,opening);
    addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
    return;
  }

  if (path === '/dashboard') {
    const { renderDashboard } = await import('./pages/dashboard.js');
    const load = () => authenticatedRequest(user, '/api/dashboard', 'GET');
    renderDashboard(landing, {
      initial: await load(), load, name: account.displayName || user.displayName, email:user.email, uid:user.uid, plan:account.plan, planActiveUntil:account.planActiveUntil, photoUrl: avatarUrl(account.avatar)||user.photoURL, request,
      save: (trade) => authenticatedRequest(user, '/api/trades', 'POST', trade),
      loadCalendar: () => authenticatedRequest(user, '/api/calendar', 'GET'),
      loadCalendarMonth: (month) => authenticatedRequest(user, '/api/calendar/month?month=' + encodeURIComponent(month), 'GET'),
      loadCalendarDay: (day, market) => authenticatedRequest(user, '/api/calendar/day?date=' + encodeURIComponent(day) + (market ? '&view=market' : ''), 'GET'),
      signOut: () => signOutCleanly(() => signOut(auth)),
    });
    playPlanUpdate(account,user,request,opening);
    addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
    return;
  }

  const title = appPages[path];
  const fragment = document.querySelector('#pending-page').content.cloneNode(true);
  fragment.querySelector('h1').textContent = title;
  document.title = title + ' — Ledgerline';
  const button = fragment.querySelector('[data-sign-out]');
  const message = fragment.querySelector('.auth-message');
  const status = fragment.querySelector('[data-account-status]');
  const since = new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(new Date(account.createdAt));
  status.textContent = 'Ledgerline member since ' + since + '.';
  status.hidden = false;
  button.hidden = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await signOutCleanly(() => signOut(auth));
      location.replace('/');
    } catch {
      message.textContent = 'Unable to sign out. Please try again.';
      message.hidden = false;
      button.disabled = false;
    }
  });
  const accountPage = fragment.firstElementChild;
  landing.replaceWith(fragment);
  animatePageEntry(accountPage);
  playPlanUpdate(account,user,request,opening);
  addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload();
  });
}
