/* Which device is this, and is it allowed in?
   - Every /api call carries a random device id. The server lists devices under Settings, and a person can end one.
   - A device that was ended is signed out here. A new device on an account that asks for approval waits in a dialog
     until a device that is already signed in approves it.
   - Signing out ends this device's entry too, so the list stays honest. */
import { auth } from './firebase-session.js';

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
  let registered = false, waiting = null;

  const call = async (init) => {
    const token = await auth.currentUser?.getIdToken();
    const response = await base('/api/sessions' + (init.url ?? ''), { headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'X-Device-Session': deviceId() }, signal: AbortSignal.timeout(10000), ...init });
    return { ok: response.ok, status: response.status, data: await response.json().catch(() => ({})) };
  };
  const register = async () => {
    const { ok, data } = await call({ method: 'POST', body: JSON.stringify({ action: 'register', id: deviceId() }) });
    return ok ? data.status : 'error';
  };
  const endHere = (message) => {
    forgetDevice();
    auth.signOut().catch(() => {}).finally(() => location.replace('/auth' + (message ? '?reason=' + message : '')));
  };

  function waitForApproval() {
    if (waiting) return waiting;
    waiting = new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'n-out dash-dialog mfa-dialog';
      dialog.setAttribute('aria-label', 'Waiting for approval');
      const title = Object.assign(document.createElement('h2'), { textContent: 'Approve this sign-in' });
      const text = Object.assign(document.createElement('p'), { textContent: 'This device is new. Open Ledgerline on a device where you are already signed in and approve it under Settings, Devices. The request expires in 10 minutes.' });
      const status = Object.assign(document.createElement('p'), { textContent: 'Waiting…' });
      status.setAttribute('role', 'status');
      const cancel = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-secondary', textContent: 'Cancel and sign out' });
      dialog.append(title, text, status, cancel);
      dialog.addEventListener('cancel', (event) => event.preventDefault());
      document.body.append(dialog); dialog.showModal();
      let stopped = false;
      const finish = (ok) => { stopped = true; dialog.close(); dialog.remove(); waiting = null; resolve(ok); };
      cancel.onclick = () => { stopped = true; endHere(); };
      (async function poll() {
        while (!stopped) {
          await new Promise((r) => setTimeout(r, 3000));
          try {
            const { data } = await call({ method: 'GET' });
            if (data.status === 'active') return finish(true);
            if (data.status === 'denied' || data.status === 'revoked' || data.status === 'unknown') { status.textContent = 'This sign-in was not approved.'; setTimeout(() => endHere('device'), 1500); return; }
          } catch { /* keep waiting */ }
        }
      })();
    });
    return waiting;
  }


  /* On a signed-in device: when another device is waiting for approval, ask right here, on whatever page is open. */
  let watching = false;
  function watchForApprovals() {
    if (watching) return;
    watching = true;
    let open = false;
    const ask = (device) => new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.className = 'n-out dash-dialog mfa-dialog';
      dialog.setAttribute('aria-label', 'Approve a new sign-in');
      const text = Object.assign(document.createElement('p'), { textContent: device.label + (device.place ? ' near ' + device.place : '') + (device.ip ? ' (' + device.ip + ')' : '') + ' is trying to sign in to your account. Only approve it if this is you.' });
      const status = Object.assign(document.createElement('p'), { textContent: '' });
      status.setAttribute('role', 'status');
      const row = document.createElement('div'); row.className = 'btn-row';
      const send = (action) => async () => {
        row.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        const result = await call({ method: 'POST', body: JSON.stringify({ action, id: device.id }) }).catch(() => ({ ok: false, data: {} }));
        if (!result.ok && result.status !== 404) { status.textContent = result.data.error ?? 'Could not save that. Try again.'; row.querySelectorAll('button').forEach((b) => { b.disabled = false; }); return; }
        dialog.close();
      };
      const approve = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-primary', textContent: 'Approve' });
      const deny = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-secondary', textContent: 'Deny' });
      approve.onclick = send('approve'); deny.onclick = send('deny');
      const later = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-ghost', textContent: 'Decide later' });
      later.onclick = () => dialog.close();
      row.append(approve, deny, later);
      dialog.append(Object.assign(document.createElement('h2'), { textContent: 'Approve this sign-in?' }), text, row, status);
      dialog.addEventListener('close', () => { dialog.remove(); resolve(); });
      document.body.append(dialog); dialog.showModal();
    });
    const seen = new Set();
    setInterval(async () => {
      if (open || document.hidden || !auth.currentUser) return;
      try {
        const { data } = await call({ method: 'GET', url: '?pending=1' });
        const next = (data.pending ?? []).find((d) => !seen.has(d.id));
        if (!next) return;
        seen.add(next.id); open = true;     // "Decide later" asks only once per page load; the Devices list keeps the request
        await ask(next); open = false;
      } catch { open = false; }
    }, 10000);
  }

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
        if (status === 'pending') { await waitForApproval(); watchForApprovals(); }
        else if (status === 'revoked' || status === 'denied') endHere('device');
        else if (status === 'active') watchForApprovals();
      }
      return response;
    }
    if (response.status !== 401 && response.status !== 403) return response;
    const body = await response.clone().json().catch(() => ({}));
    if (body.sessionRevoked) { endHere('device'); return response; }
    if (body.sessionRequired) {
      const status = await register().catch(() => 'error');
      if (status === 'revoked' || status === 'denied') { endHere('device'); return response; }
      if (status === 'pending') { await waitForApproval(); watchForApprovals(); }
      else if (status === 'error') return response;
      else watchForApprovals();
      return base(input, withId());
    }
    if (body.approvalPending) { await waitForApproval(); return base(input, withId()); }
    return response;
  };

  // Signing out ends this device on the server first, so the list never shows a device that has left.
  const original = auth.signOut.bind(auth);
  auth.signOut = async () => {
    try { if (auth.currentUser) await call({ method: 'POST', body: JSON.stringify({ action: 'revoke', id: deviceId() }), signal: AbortSignal.timeout(3000) }); } catch { /* sign out anyway */ }
    forgetDevice();
    return original();
  };
}
