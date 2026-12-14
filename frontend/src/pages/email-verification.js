import { sendEmailVerification, signOut } from 'firebase/auth';
import { mountPage } from './shared.js';
import { isAppleRelay } from '../auth-input.js';
import { clearVisitTheme } from '../theme-preference.js';
import {
  afterVerificationSend, PROVIDER_COOLDOWN_MS, resendTimer,
  verificationResendKey, verificationResendState,
} from './email-verification-cooldown.js';

export function renderEmailVerification(previous, auth, user, { authPath, verificationReturnPath = authPath, sendAutomatically, onVerified }) {
  document.title = 'Verify your email — Ledgerline';
  const page = mountPage(previous, `
    <main class="n-root auth-page pending-page verification-page">
      <div class="n-out">
        <a href="/">Ledgerline</a>
        <h1 tabindex="-1">Verify your email</h1>
        <p>We’ll send a verification link to <strong data-verification-email></strong>. Open it, then return here to continue.</p>
        <p data-relay-note hidden>This is an Apple relay address. Look for the link in the inbox Apple forwards to. If it doesn’t arrive, check your Apple account’s forwarding settings or use another account.</p>
        <div class="verification-actions">
          <button type="button" class="btn btn-primary" data-check-verification>I’ve verified my email</button>
          <button type="button" class="btn btn-secondary" data-send-verification>Send verification email</button>
          <button type="button" class="btn btn-ghost" data-switch-account>Use another account</button>
        </div>
        <p class="verification-status" role="status"></p>
        <p data-verification-time role="timer" hidden></p>
      </div>
    </main>
  `);
  page.querySelector('h1').focus({ preventScroll: true });
  page.querySelector('[data-verification-email]').textContent = user.email ?? 'your account email';
  page.querySelector('[data-relay-note]').hidden = !isAppleRelay(user.email);
  const send = page.querySelector('[data-send-verification]');
  const check = page.querySelector('[data-check-verification]');
  const switchAccount = page.querySelector('[data-switch-account]');
  const status = page.querySelector('[role="status"]');
  let sending = false;
  const timer = page.querySelector('[data-verification-time]');
  const storageKey = verificationResendKey(user.uid);
  let delivery = verificationResendState(null);
  let timerId;
  try { delivery = verificationResendState(JSON.parse(localStorage.getItem(storageKey))); } catch {}
  function remember(state) {
    delivery = state;
    try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch {}
  }
  function updateTimer() {
    clearTimeout(timerId);
    if (!page.isConnected) return;
    const wait = !complete && delivery.availableAt > Date.now();
    timer.hidden = !wait;
    timer.textContent = wait ? 'Try again in ' + resendTimer(delivery.availableAt) : '';
    send.disabled = sending || wait || complete;
    send.textContent = delivery.sent ? 'Resend verification email' : 'Send verification email';
    if (wait) timerId = setTimeout(updateTimer, Math.min(1000, delivery.availableAt - Date.now()));
  }
  let checking = false;
  let complete = false;

  async function sendLink() {
    if (sending || complete || auth.currentUser?.uid !== user.uid) return;
    // Shared browser storage carries the count across reloads and tabs.
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) delivery = verificationResendState(JSON.parse(saved));
    } catch {}
    if (delivery.availableAt > Date.now()) { updateTimer(); return; }
    sending = send.disabled = true;
    status.textContent = 'Sending your verification email…';
    try {
      try {
        await sendEmailVerification(user, { url: new URL(verificationReturnPath, location.origin).href });
      } catch (error) {
        if (error.code !== 'auth/unauthorized-continue-uri') throw error;
        // The Firebase-hosted verification page can still verify the address.
        await sendEmailVerification(user);
      }
      if (!checking) status.textContent = 'Verification email sent. Check your inbox and spam folder.';
      remember(afterVerificationSend(delivery));
    } catch (error) {
      const limited = error.code === 'auth/too-many-requests';
      if (limited) remember({ ...delivery, count: 0, availableAt: Date.now() + PROVIDER_COOLDOWN_MS });
      if (!checking) status.textContent = limited
        ? 'Too many emails requested. Wait for the timer and try again.'
        : 'We couldn’t send the email. Try again in a moment.';
    } finally {
      sending = false;
      updateTimer();
    }
  }

  async function checkVerification(showStatus) {
    if (checking || complete || auth.currentUser?.uid !== user.uid) return;
    checking = check.disabled = true;
    if (showStatus) status.textContent = 'Checking your verification…';
    try {
      await user.reload();
      if (auth.currentUser?.uid !== user.uid) return;
      if (user.emailVerified !== true) {
        if (showStatus) status.textContent = 'Your email is still unverified. Open the link in your inbox and try again.';
        return;
      }
      await user.getIdToken(true);
      if (auth.currentUser?.uid !== user.uid) return;
      complete = send.disabled = switchAccount.disabled = true;
      updateTimer();
      status.textContent = 'Email verified. Opening Ledgerline…';
      onVerified(page);
    } catch {
      if (showStatus) status.textContent = 'We couldn’t check your email status. Try again in a moment.';
    } finally {
      checking = false;
      check.disabled = complete;
    }
  }

  send.addEventListener('click', sendLink);
  check.addEventListener('click', () => void checkVerification(true));
  switchAccount.addEventListener('click', async () => {
    switchAccount.disabled = true;
    try {
      await signOut(auth);
      clearVisitTheme();
      location.replace(authPath);
    } catch {
      status.textContent = 'We couldn’t sign you out. Try again in a moment.';
      switchAccount.disabled = false;
    }
  });
  updateTimer();
  if (sendAutomatically && !delivery.sent) void sendLink();
  else void checkVerification(false);
}
