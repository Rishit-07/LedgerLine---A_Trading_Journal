import { auth } from './firebase-session.js';
import { clearVisitTheme } from './theme-preference.js';

const KEY = 'ledgerline-device';
let memoryId = null;
export function deviceId() {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
    return id;
  } catch { return (memoryId ??= crypto.randomUUID()); }
}
const forgetDevice = () => { memoryId = null; try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ } };
const sameOriginApi = (input) => { const url = new URL(typeof input === 'string' ? input : input.url, location.href); return url.origin === location.origin && url.pathname.startsWith('/api/'); };
const pathOf = (input) => new URL(typeof input === 'string' ? input : input.url, location.href).pathname;

export function installDeviceSession() {
  const base = window.fetch;          // the two-step wrapper installed before this one, so its header is added for us
  let registered = false;

  const call = async (init) => {
    const signal = init.signal ?? AbortSignal.timeout(10000);
    const token = await auth.currentUser?.getIdToken();
    signal.throwIfAborted();
    const response = await base('/api/sessions' + (init.url ?? ''), { headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Device-Session': deviceId() }, ...init, signal });
    return { ok: response.ok, status: response.status, data: await response.json().catch(() => ({})) };
  };
  const register = async () => {
    const { ok, data } = await call({ method: 'POST', body: JSON.stringify({ action: 'register', id: deviceId() }) });
    return ok ? data.status : 'error';
  };
  const endHere = (message) => {
    forgetDevice();
    clearVisitTheme();
    auth.signOut().catch(() => {}).finally(() => location.replace('/auth' + (message ? '?reason=' + message : '')));
  };

  window.fetch = async (input, init = {}) => {
    if (!sameOriginApi(input)) return base(input, init);
    const path = pathOf(input);
    const withId = () => { const headers = new Headers(init.headers ?? (typeof input === 'string' ? undefined : input.headers)); headers.set('X-Device-Session', deviceId()); return { ...init, headers }; };
    const response = await base(input, withId());
    if (path === '/api/sessions') return response;
    if (response.ok) {
      // First successful account load on this page: make sure this device is on the list.
      if (path === '/api/account' && !registered) {
        registered = true;
        const status = await register().catch(() => 'error');
        if (status === 'revoked' || status === 'denied') endHere('device');
      }
      return response;
    }
    if (response.status !== 401 && response.status !== 403) return response;
    const body = await response.clone().json().catch(() => ({}));
    if (body.sessionRevoked) { endHere('device'); return response; }
    if (body.sessionRequired) {
      const status = await register().catch(() => 'error');
      if (status === 'revoked' || status === 'denied') { endHere('device'); return response; }
      if (status !== 'active') return response;
      return base(input, withId());
    }
    return response;
  };

  // Signing out ends this device on the server first, so the list never shows a device that has left.
  const original = auth.signOut.bind(auth);
  auth.signOut = async () => {
    try {
      if (auth.currentUser) {
        const signal = AbortSignal.timeout(3000);
        const timeout = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
        // Token refresh and an interrupted API request both count toward the deadline.
        await Promise.race([timeout, call({ method: 'POST', body: JSON.stringify({ action: 'revoke', id: deviceId() }), signal })]);
      }
    } catch { /* Revoke remotely when possible; always sign out locally. */ }
    forgetDevice();
    return original();
  };
}
