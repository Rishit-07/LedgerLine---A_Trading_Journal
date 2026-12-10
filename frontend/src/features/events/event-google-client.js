const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
let pending;

export function loadEventGoogle() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    const fail = () => { script.remove(); reject(Error('Google sign-in could not load. Try again or paste a meeting link.')); };
    const timeout = setTimeout(fail, 8000);
    script.addEventListener('load', () => {
      clearTimeout(timeout);
      if (window.google?.accounts?.oauth2) resolve(); else fail();
    }, { once: true });
    script.addEventListener('error', () => { clearTimeout(timeout); fail(); }, { once: true });
    document.head.append(script);
  }).catch((error) => { pending = null; throw error; });
  return pending;
}

export function eventGoogleCode(clientId) {
  return new Promise((resolve, reject) => {
    window.google.accounts.oauth2.initCodeClient({
      client_id: clientId,
      scope: CALENDAR_SCOPE,
      ux_mode: 'popup',
      callback: (result) => result.code ? resolve(result.code) : reject(Error('Google Calendar wasn’t connected.')),
      error_callback: () => reject(Error('Google Calendar sign-in was closed or blocked. Try again.')),
    }).requestCode();
  });
}
