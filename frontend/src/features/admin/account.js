import { profileInitials } from '../../pages/profile-name.js';
import { bindPageTheme } from '../../pages/shared.js';
import { bindAccountDevices, devicesMarkup } from '../../pages/account-devices.js';
import { ADMIN_SHORTCUTS, adminShortcut, paintAdminShortcut, setAdminShortcut } from './account-preferences.js';

export const adminProfilePage = {
  title: 'Admin profile',
  description: 'The account you use to sign in to the LedgerLine admin console.',
  endpoint: '/api/admin?view=account',
  content: `<section class="ws-card ad-account" data-admin-profile>
    <header class="ad-profile-head">
      <span class="ad-profile-avatar" aria-hidden="true"><span data-admin-initials></span><img alt="" width="56" height="56" referrerpolicy="no-referrer" hidden></span>
      <div><h2 data-admin-display></h2><span class="ad-pill">Administrator</span></div>
    </header>
    <dl class="ad-kv">
      <dt>Sign-in email</dt><dd data-admin-email></dd>
      <dt>Verification</dt><dd>Email verified</dd>
    </dl>
    <form class="ad-form" data-admin-name-form>
      <label>Display name<input name="displayName" maxlength="100" autocomplete="name" required></label>
      <p>This changes your sign-in name, not your email or admin access.</p>
      <div class="ad-bar"><button type="submit" class="btn btn-primary" disabled>Save display name</button><a class="btn btn-secondary" href="/admin/settings">Admin settings</a></div>
      <p role="status" data-admin-name-status></p>
    </form>
  </section>`,
  bind(page, { identity, saveDisplayName }) {
    const root = page.querySelector('[data-admin-profile]');
    const form = root.querySelector('form');
    const input = form.elements.displayName;
    const button = form.querySelector('button');
    const status = form.querySelector('[data-admin-name-status]');
    let name = identity.name?.trim() || '';
    const paint = () => {
      const label = name || 'Administrator';
      root.querySelector('[data-admin-display]').textContent = label;
      root.querySelector('[data-admin-initials]').textContent = profileInitials(label);
      page.querySelector('[data-account-name]').textContent = label;
      for (const node of page.querySelectorAll('[data-account-initials]')) node.textContent = profileInitials(label);
      root.querySelector('[data-admin-email]').textContent = identity.email || 'Unavailable';
    };
    paint();
    input.value = name;
    const image = root.querySelector('img');
    if (/^https:\/\//i.test(identity.photoUrl || '')) {
      image.addEventListener('load', () => { image.hidden = false; });
      image.addEventListener('error', () => { image.hidden = true; });
      image.src = identity.photoUrl;
    }
    let saving = false;
    const update = () => { button.disabled = saving || !input.value.trim() || input.value.trim() === name; };
    input.addEventListener('input', update);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const value = input.value.trim();
      if (saving || !value || value === name || value.length > 100) return;
      saving = true;
      input.readOnly = true;
      update();
      status.textContent = 'Saving…';
      try {
        await saveDisplayName(value);
        name = input.value = value;
        paint();
        status.textContent = 'Display name saved.';
      } catch {
        status.textContent = 'Could not save your display name. Try again.';
      } finally {
        saving = false;
        input.readOnly = false;
        update();
      }
    });
  },
};

export const adminSettingsPage = {
  title: 'Admin settings',
  description: 'Protect your account and set up the console for your daily work.',
  endpoint: '/api/admin?view=account',
  content: `<section class="ws-card ad-account" data-admin-settings>
    <div class="ad-account-grid">
      <section class="ad-panel" aria-labelledby="ad-security-title">
        <h2 id="ad-security-title">Two-step sign-in</h2>
        <p>Use an authenticator app to protect access to the admin console.</p>
        <p data-ad-security-policy hidden>The server requires two-step sign-in for administrators.</p>
        <p role="status" data-ad-mfa-status>Checking your sign-in settings…</p>
        <div class="ad-bar">
          <button type="button" class="btn btn-primary" data-ad-mfa-enable hidden>Set up two-step sign-in</button>
          <button type="button" class="btn btn-secondary" data-ad-mfa-retry hidden>Try again</button>
        </div>
      </section>
      <section class="ad-panel" aria-labelledby="ad-workspace-title" data-ad-workspace-settings>
        <h2 id="ad-workspace-title">Console preferences</h2>
        <p>Appearance and shortcuts are saved in this browser.</p>
        <div class="ad-bar"><strong>Appearance</strong><button type="button" class="btn btn-secondary" data-page-theme data-no-icon><span data-theme-label>Dark mode</span></button></div>
        <form class="ad-form" data-ad-shortcut-form>
          <label>Pin a page to the admin toolbar<select name="shortcut">${ADMIN_SHORTCUTS.map(([url,name]) => `<option value="${url}">${url === '/admin' ? 'No pinned page' : name}</option>`).join('')}</select></label>
          <button type="submit" class="btn btn-secondary">Save shortcut</button>
          <p role="status"></p>
        </form>
      </section>
      <section class="ad-panel" aria-labelledby="ad-devices-title">
        <h2 id="ad-devices-title">Signed-in devices</h2>
        ${devicesMarkup}
      </section>
      <section class="ad-panel" aria-labelledby="ad-governance-title">
        <h2 id="ad-governance-title">Admin oversight</h2>
        <p>Review sensitive actions and investigate issues where they happen.</p>
        <div class="ad-bar"><a class="btn btn-secondary" href="/admin/audit">Audit log</a><a class="btn btn-secondary" href="/admin/chat">Message reports</a><a class="btn btn-secondary" href="/admin/analytics">Site health</a></div>
        <a href="/admin/profile">Manage admin profile</a>
      </section>
    </div>
  </section>`,
  bind(page, { uid, request, data, readTwoStepStatus, enableTwoStep }) {
    const root = page.querySelector('[data-admin-settings]');
    bindPageTheme(root.querySelector('[data-ad-workspace-settings]'));
    bindAccountDevices(root, request);
    root.querySelector('[data-ad-security-policy]').hidden = !data.twoStepRequired;
    const status = root.querySelector('[data-ad-mfa-status]');
    const enable = root.querySelector('[data-ad-mfa-enable]');
    const retry = root.querySelector('[data-ad-mfa-retry]');
    const refresh = async () => {
      enable.hidden = retry.hidden = true;
      try {
        const state = await readTwoStepStatus();
        status.textContent = state.enabled
          ? 'Two-step sign-in is on. Recovery codes left: ' + state.recoveryLeft + '.'
          : state.available ? 'Two-step sign-in is off.' : 'Two-step sign-in is unavailable on this server.';
        enable.hidden = !state.available || state.enabled;
      } catch {
        status.textContent = 'Could not check two-step sign-in.';
        retry.hidden = false;
      }
    };
    retry.addEventListener('click', () => { void refresh(); });
    enable.addEventListener('click', async () => {
      enable.disabled = true;
      try { if (await enableTwoStep()) await refresh(); }
      catch (error) { status.textContent = error.message || 'Could not set up two-step sign-in.'; }
      finally { enable.disabled = false; }
    });
    void refresh();

    const form = root.querySelector('[data-ad-shortcut-form]');
    form.elements.shortcut.value = adminShortcut(uid)[0];
    form.addEventListener('submit', event => {
      event.preventDefault();
      const saved = setAdminShortcut(uid, form.elements.shortcut.value);
      if (saved) paintAdminShortcut(page, uid, '/admin/settings');
      form.querySelector('[role=status]').textContent = saved ? 'Shortcut saved.' : 'This browser didn’t save your shortcut.';
    });
  },
};
