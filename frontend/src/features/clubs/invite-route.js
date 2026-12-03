// Keep the invite credential in the fragment so a scan never sends it in a GET.
const prefix = '#invite=';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu;

export function clubInviteCode(hash) {
  const value = typeof hash === 'string' && hash.startsWith(prefix) ? hash.slice(prefix.length) : '';
  return uuid.test(value) ? value.toLowerCase() : '';
}

export function clubInviteHash(code) {
  return typeof code === 'string' && uuid.test(code) ? prefix + code.toLowerCase() : '';
}

export function clubInviteDestination(next) {
  const prefix = '/clubs';
  if (typeof next !== 'string' || !next.startsWith(prefix + '#')) return null;
  const code = clubInviteCode(next.slice(prefix.length));
  return code ? prefix + clubInviteHash(code) : null;
}

export function clubInvitePageHash(path, hash) {
  return path === '/clubs' || path === '/onboarding' ? clubInviteHash(clubInviteCode(hash)) : '';
}
