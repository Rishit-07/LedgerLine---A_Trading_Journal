/* Passkeys in the browser: sign in with a fingerprint, face or screen lock, and manage them in Settings.
   The server does every check. This file only carries the messages between the device and the server. */
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { signInWithCustomToken } from 'firebase/auth';
import { auth } from './firebase-session.js';

export const passkeysSupported = () => { try { return browserSupportsWebAuthn(); } catch { return false; } };

const problem = (message, extra = {}) => Object.assign(new Error(message), { passkeyMessage: message, ...extra });
const cancelled = (error) => ['NotAllowedError', 'AbortError'].includes(error?.name) || error?.code === 'ERROR_CEREMONY_ABORTED';

async function send(path, { method = 'POST', body, signedIn = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (signedIn) headers.Authorization = 'Bearer ' + await auth.currentUser.getIdToken();
  let response;
  try {
    response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  } catch { throw problem('Check your connection and try again.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw problem(data.error ?? 'Something went wrong. Try again.', { status: response.status, reauth: data.reauth === true });
  return data;
}

let availability = null;
/** True only if this browser can do passkeys and the server has them switched on. Never throws. */
export function passkeysAvailable() {
  availability ??= passkeysSupported()
    ? send('/api/passkeys/available', { method: 'GET' }).then((data) => data.available === true).catch(() => false)
    : Promise.resolve(false);
  return availability;
}

/** Sign in without a password. Resolves with the Firebase user credential, like the other sign-in methods. */
export async function signInWithPasskey() {
  if (!passkeysSupported()) throw problem('This browser does not support passkeys. Use your password instead.');
  const { options } = await send('/api/passkeys/login/options', { body: {} });
  let assertion;
  try { assertion = await startAuthentication({ optionsJSON: options }); }
  catch (error) {
    throw problem(cancelled(error) ? 'Passkey sign-in was canceled.' : 'That passkey could not be used. Try again, or use your password.');
  }
  const { token } = await send('/api/passkeys/login/verify', { body: { response: assertion } });
  return signInWithCustomToken(auth, token);
}

export const listPasskeys = () => send('/api/passkeys', { method: 'GET', signedIn: true });

/** Create a passkey on this device. Resolves with the saved passkey, or null if the person canceled. */
export async function addPasskey(name) {
  if (!passkeysSupported()) throw problem('This browser does not support passkeys.');
  const { options } = await send('/api/passkeys/register/options', { body: {}, signedIn: true });
  let response;
  try { response = await startRegistration({ optionsJSON: options }); }
  catch (error) {
    if (cancelled(error)) return null;
    if (error?.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') throw problem('This device already has a passkey for your account.');
    throw problem('Your device could not create a passkey. Make sure a screen lock, fingerprint or face unlock is set up, then try again.');
  }
  return (await send('/api/passkeys/register/verify', { body: { response, name }, signedIn: true })).passkey;
}

export const removePasskey = (id) => send('/api/passkeys/remove', { body: { id }, signedIn: true });
