// New continuation URLs keep this bearer invite out of server URLs. The original
// share link still accepts its existing token query parameter.
export const mentorInvitePath = '/mentor/join';
const key = 'mentor-invite';
const prefix = '#' + key + '=';
const validToken = /^[A-Za-z0-9_-]{43}$/;
const maxAge = 30 * 60 * 1000;

export function mentorInviteToken(search = '', hash = '') {
  if (hash.startsWith(prefix)) {
    const token = hash.slice(prefix.length);
    return validToken.test(token) ? token : '';
  }
  const values = new URLSearchParams(search).getAll('token');
  return values.length === 1 && validToken.test(values[0]) ? values[0] : '';
}

export function mentorInviteHash(token) {
  return typeof token === 'string' && validToken.test(token) ? prefix + token : '';
}

export function mentorInviteDestination(next) {
  if (typeof next !== 'string' || !next.startsWith(mentorInvitePath + prefix)) return null;
  const token = mentorInviteToken('', next.slice(mentorInvitePath.length));
  return token ? mentorInvitePath + mentorInviteHash(token) : null;
}

// Firebase's email action link receives a generic return URL, not the token.
// The same signed-in account can resume in another tab on this browser.
const pendingKey = uid => 'ledgerline.pending-mentor-invite.' + uid;
export function rememberMentorVerification(uid, destination, storage, now = Date.now()) {
  if (!uid || !mentorInviteDestination(destination)) return;
  try {
    (storage ?? localStorage).setItem(pendingKey(uid), JSON.stringify({ destination, expires: now + maxAge }));
  } catch { /* the invite remains in the original tab */ }
}

export function resumeMentorVerification(uid, storage, now = Date.now()) {
  if (!uid) return null;
  try {
    const store = storage ?? localStorage;
    const raw = store.getItem(pendingKey(uid));
    if (!raw) return null;
    const { destination, expires } = JSON.parse(raw);
    if (Number.isFinite(expires) && expires > now) return mentorInviteDestination(destination);
    store.removeItem(pendingKey(uid));
  } catch { /* unavailable browser storage */ }
  return null;
}

export function clearMentorVerification(uid, storage) {
  if (!uid) return;
  try { (storage ?? localStorage).removeItem(pendingKey(uid)); } catch { /* optional storage */ }
}
