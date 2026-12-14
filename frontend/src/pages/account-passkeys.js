import { node } from './workspace-ui.js';
import { addPasskey, listPasskeys, passkeysSupported, removePasskey } from '../passkeys.js';
import './account-passkeys.css';

/** Sits inside Settings, Sign-in and security, under the two-step section. Stays hidden unless the server has passkeys on. */
export const passkeysMarkup = `<div class="account-panel-divider passkeys" data-passkeys hidden>
  <h3>Passkeys</h3>
  <p>Sign in with your fingerprint, face or screen lock instead of a password. The secret never leaves your device, so there is nothing to phish or leak. Two-step codes and new-device checks still apply.</p>
  <div class="passkey-list" data-passkey-list role="list"></div>
  <p data-passkey-empty hidden>No passkeys yet.</p>
  <p data-passkey-state role="status"></p>
  <div class="btn-row"><button type="button" class="btn btn-primary" data-passkey-add>Add a passkey</button></div>
</div>`;

const when = (value) => {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

export function bindPasskeys(page) {
  const root = page.querySelector('[data-passkeys]');
  if (!root || !passkeysSupported()) return;
  const list = root.querySelector('[data-passkey-list]');
  const empty = root.querySelector('[data-passkey-empty]');
  const state = root.querySelector('[data-passkey-state]');
  const add = root.querySelector('[data-passkey-add]');
  let busy = false;
  const lock = (on) => { busy = on; add.disabled = on; list.querySelectorAll('button').forEach((b) => { b.disabled = on; }); };
  const say = (text) => { state.textContent = text; };

  const paint = (data) => {
    list.replaceChildren(...data.items.map((item) => {
      const row = node('div', '', 'passkey-row');
      row.setAttribute('role', 'listitem');
      const label = node('div', '', 'passkey-label');
      label.append(node('strong', item.name), node('small', ['Added ' + when(item.createdAt), item.lastUsedAt ? 'Last used ' + when(item.lastUsedAt) : 'Not used yet'].filter(Boolean).join(' · ')));
      const remove = node('button', 'Remove', 'btn btn-secondary');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Remove passkey ' + item.name);
      remove.addEventListener('click', async () => {
        if (busy || !confirm('Remove "' + item.name + '"? It will no longer sign in to your account.')) return;
        lock(true); say('');
        try { await removePasskey(item.id); say('Passkey removed. Anything signed in with it was signed out, and you will be asked to sign in again soon.'); await load(); }
        catch (error) { say(error.message); }
        finally { lock(false); }
      });
      row.append(label, remove);
      return row;
    }));
    empty.hidden = data.items.length > 0;
    add.hidden = data.items.length >= (data.max ?? 10);
  };

  async function load() {
    try {
      const data = await listPasskeys();
      if (!data.available) { root.hidden = true; return; }
      root.hidden = false;
      paint(data);
    } catch { root.hidden = true; }   // the rest of Settings still works without this section
  }

  add.addEventListener('click', async () => {
    if (busy) return;
    lock(true); say('Follow the prompt on your device…');
    try {
      const saved = await addPasskey();
      say(saved ? 'Passkey added. You can use it the next time you sign in.' : 'Passkey setup was canceled.');
      if (saved) await load();
    } catch (error) { say(error.message); }
    finally { lock(false); }
  });
  void load();
}
