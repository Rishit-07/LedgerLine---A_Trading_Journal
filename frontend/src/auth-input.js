// The browser's email control validates the format, without restricting domains
// or rewriting addresses (including aliases and Apple relay addresses).
export function authEmail(value, valid = true) {
  const email = String(value ?? '').trim();
  return valid && email ? email : null;
}

export const SIGNUP_PASSWORD_MIN = 7;
const minPasswordMessage = `Use at least ${SIGNUP_PASSWORD_MIN} characters.`;
const predictable = /^(?:password|passw0rd|qwerty|letmein|ledgerline|1234567|7654321|0987654|abcdefg)[0-9\p{P}\p{S}\p{Zs}]*$/iu;

export function signupPasswordStrength(secret) {
  if (!secret) return { level: 0, label: 'Password strength', problem: null };
  const length = [...secret].length;
  const trimmed = secret.trim();
  const weak = problem => ({ level: 1, label: 'Weak', problem });
  if (!trimmed) return weak('Choose a password that contains something other than spaces.');
  if (length < SIGNUP_PASSWORD_MIN) return weak(minPasswordMessage);
  if (predictable.test(trimmed) || /^(.{1,4})\1+$/iu.test(trimmed)
    || [...new Set(trimmed.toLowerCase())].length < 5) {
    return weak('Avoid common or repeated patterns. Try several unrelated words.');
  }
  if (length >= 20) return { level: 4, label: 'Strong', problem: null };
  if (length >= 12) return { level: 3, label: 'Good', problem: null };
  return { level: 2, label: 'Fair', problem: null };
}

export function passwordProblem(secret, creating) {
  if (!secret) return 'Enter your password.';
  // Do not trim the secret sent to Firebase. Existing credentials are not
  // revalidated against a newer signup rule.
  if (!creating) return null;
  return signupPasswordStrength(secret).problem;
}

export const hasExistingAccount = code =>
  code === 'auth/email-already-in-use' || code === 'auth/account-exists-with-different-credential';

export const isAppleRelay = email =>
  typeof email === 'string' && /^[^@]+@privaterelay\.appleid\.com$/i.test(email.trim());
