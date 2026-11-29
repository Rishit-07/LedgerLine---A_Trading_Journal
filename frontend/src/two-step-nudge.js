/* A gentle reminder, on the dashboard, for accounts that have not turned on two-step sign-in. Asked again after a week. */
import { twoStepStatus } from './mfa.js';

const KEY = 'ledgerline-2fa-nudge';
const WEEK = 7 * 24 * 3600 * 1000;

export async function nudgeTwoStep(host) {
  try {
    const until = Number(localStorage.getItem(KEY) ?? 0);
    if (until > Date.now()) return;
  } catch { /* storage unavailable: show it */ }
  let state;
  try { state = await twoStepStatus(); } catch { return; }
  if (!state.available || state.enabled || !host?.isConnected) return;
  const box = document.createElement('section');
  box.className = 'n-out';
  box.setAttribute('role', 'alert');
  box.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px;justify-content:space-between;padding:14px 18px;margin-bottom:16px';
  const text = document.createElement('div');
  const title = Object.assign(document.createElement('strong'), { textContent: 'Protect your journal with two-step sign-in' });
  const body = Object.assign(document.createElement('p'), { textContent: 'It takes a minute: you add an authenticator app, and sign-ins then ask for a 6-digit code. Turning it on also lets you approve new devices.' });
  body.style.margin = '4px 0 0';
  text.append(title, body);
  const row = document.createElement('div'); row.className = 'btn-row';
  const turnOn = Object.assign(document.createElement('a'), { className: 'btn btn-primary', href: '/settings#security', textContent: 'Turn it on' });
  const later = Object.assign(document.createElement('button'), { type: 'button', className: 'btn btn-ghost', textContent: 'Not now' });
  later.onclick = () => { try { localStorage.setItem(KEY, String(Date.now() + WEEK)); } catch { /* ignore */ } box.remove(); };
  row.append(turnOn, later);
  box.append(text, row);
  host.prepend(box);
}
