// Keep in sync with the backend signup version and the published notice.
export const signupAcceptance = Object.freeze({ version: '2026-12-03', adult: true, acceptTerms: true });
const key = 'ledgerline-signup';
let pending = null;

export const signupDisclosure = `
  <fieldset class="signup-disclosure n-in">
    <legend>Before you create an account</legend>
    <p>We use your email and profile details to sign you in, and store what you add to run your trading journal. Google sign-in can share your name and photo. You can manage optional data uses and download or delete account data in Settings.</p>
    <label><input type="checkbox" name="adult" required> <span>I am 18 or older.</span></label>
    <label><input type="checkbox" name="consent" required> <span>I accept the <a href="/terms" target="_blank" rel="noopener">Terms and Conditions</a> and acknowledge the <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>
  </fieldset>`;

export function rememberSignup(uid) {
  pending = { uid, version: signupAcceptance.version };
  try { sessionStorage.setItem(key, JSON.stringify(pending)); } catch { /* keep it in memory */ }
}

export function pendingSignup(uid) {
  let saved = pending;
  try { saved ??= JSON.parse(sessionStorage.getItem(key) ?? 'null'); } catch { /* storage unavailable */ }
  return saved?.uid === uid && saved.version === signupAcceptance.version ? signupAcceptance : undefined;
}

export function clearSignup(uid) {
  if (!pendingSignup(uid)) return;
  pending = null;
  try { sessionStorage.removeItem(key); } catch { /* storage unavailable */ }
}
