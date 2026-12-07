// The browser's email control validates the format, without restricting domains
// or rewriting addresses (including aliases and Apple relay addresses).
export function authEmail(value, valid = true) {
  const email = String(value ?? '').trim();
  return valid && email ? email : null;
}

export function passwordProblem(secret, creating) {
  if (!secret) return 'Enter your password.';
  // Do not trim the secret sent to Firebase. Existing credentials are not
  // revalidated against a newer signup rule.
  if (!creating) return null;
  if (!secret.trim()) return 'Choose a password that contains something other than spaces.';
  if (secret.length < 10) return 'Choose a password with at least 10 characters.';
  return null;
}

export const hasExistingAccount = code =>
  code === 'auth/email-already-in-use' || code === 'auth/account-exists-with-different-credential';

export const isAppleRelay = email =>
  typeof email === 'string' && /^[^@]+@privaterelay\.appleid\.com$/i.test(email.trim());
