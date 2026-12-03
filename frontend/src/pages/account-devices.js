import { accountIcon } from './account-ui.js';
import { paginate } from './pagination.js';
import { button, node } from './workspace-ui.js';
import './account-devices.css';

export const devicesMarkup = `<div class="account-devices">
  <p>Review your signed-in devices. Sign out any session you don’t recognize.</p>
  <section class="account-device-group" data-device-current-group hidden aria-labelledby="device-current-title">
    <h3 id="device-current-title">Current device</h3>
    <div data-device-current></div>
  </section>
  <section class="account-device-group" aria-labelledby="device-other-title">
    <header class="account-device-heading"><h3 id="device-other-title" tabindex="-1">Other signed-in devices</h3><small data-device-count></small></header>
    <div class="account-device-list" data-device-list role="list"></div>
    <p data-device-empty hidden>No other devices are signed in.</p>
  </section>
  <div class="account-device-feedback"><p data-device-note role="status"></p><button type="button" class="btn btn-secondary" data-device-retry hidden>Try again</button></div>
  <div class="account-device-footer">
    <div><strong>Sign out other devices</strong><p>Stay signed in here. Other devices will need to sign in again.</p></div>
    <button type="button" class="btn btn-secondary" data-devices-others>Sign out all other devices</button>
  </div>
</div>`;

const age = value => {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '';
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60_000));
  const amount = minutes < 60 ? minutes : minutes < 1440 ? Math.round(minutes / 60) : Math.round(minutes / 1440);
  return minutes < 2 ? 'Active just now' : 'Active ' + amount + (minutes < 60 ? ' min ago' : minutes < 1440 ? ' h ago' : amount === 1 ? ' day ago' : ' days ago');
};

export function bindAccountDevices(page, request) {
  const currentGroup = page.querySelector('[data-device-current-group]');
  const currentPanel = page.querySelector('[data-device-current]');
  const list = page.querySelector('[data-device-list]');
  const feedback = page.querySelector('[data-device-note]');
  const retry = page.querySelector('[data-device-retry]');
  const empty = page.querySelector('[data-device-empty]');
  const count = page.querySelector('[data-device-count]');
  const bulk = page.querySelector('[data-devices-others]');
  let loading = false, saving = false;

  function row(device) {
    const name = device.label || 'Browser';
    const item = node('article', '', 'account-device-row');
    if (!device.current) item.setAttribute('role', 'listitem');
    const icon = node('span', '', 'account-device-icon');
    icon.innerHTML = accountIcon('device'); // Static SVG from the account icon map.
    const title = node('div', '', 'account-device-label');
    const header = node('div', '', 'account-device-name');
    header.append(node('strong', name));
    if (device.current) header.append(node('span', 'This device', 'account-device-current'));
    title.append(header);
    const seen = age(device.lastSeenAt);
    const context = [device.place, device.ip, seen].filter(Boolean).join(' · ');
    if (context) title.append(node('small', context));
    item.append(icon, title);
    if (!device.current) {
      const action = button('Sign out', async () => {
        if (saving) return;
        saving = true; action.disabled = true; bulk.disabled = true; feedback.textContent = '';
        try {
          await request('/api/sessions', 'POST', { action:'revoke', id:device.id });
          feedback.textContent = name + ' signed out.';
          if (await refresh()) {
            const target = list.querySelector(':scope > :not(.off-list-page) [data-device-action]') ?? page.querySelector('#device-other-title');
            target.focus({ preventScroll:true });
          }
        } catch(error) { feedback.textContent = error.message; }
        finally { saving=false; action.disabled=false; bulk.disabled=false; }
      });
      action.dataset.deviceAction = '';
      action.setAttribute('aria-label', 'Sign out ' + name + (seen ? ', ' + seen.toLowerCase() : ''));
      item.append(action);
    }
    return item;
  }

  async function refresh() {
    if (loading) return false;
    loading = true; retry.hidden = true; list.setAttribute('aria-busy','true');
    try {
      const { devices = [] } = await request('/api/sessions', 'GET');
      const current = devices.find(device => device.current);
      const others = devices.filter(device => !device.current);
      currentGroup.hidden = !current;
      currentPanel.replaceChildren(...(current ? [row(current)] : []));
      list.replaceChildren(...others.map(row));
      list.hidden = !others.length; empty.hidden = Boolean(others.length);
      count.textContent = devices.length >= 50
        ? others.length + ' shown from the 50 most recent sessions'
        : others.length + (others.length === 1 ? ' device' : ' devices');
      paginate(list, 'Signed-in devices', 5);
      return true;
    } catch(error) {
      feedback.textContent = error.message || 'Could not load signed-in devices.';
      retry.hidden = false;
      return false;
    } finally {
      loading = false; list.removeAttribute('aria-busy');
    }
  }

  retry.onclick = () => { feedback.textContent = 'Loading signed-in devices…'; void refresh().then(ok => { if (ok) feedback.textContent=''; }); };
  bulk.onclick = async () => {
    if (saving || !confirm('Sign out every other device? They sign in again to continue.')) return;
    saving = true; bulk.disabled = true;
    try {
      const result = await request('/api/sessions', 'POST', { action:'revoke_others' });
      feedback.textContent = result.ended
        ? result.ended + (result.ended === 1 ? ' device signed out.' : ' devices signed out.')
        : 'No other devices were signed in.';
      await refresh();
    } catch(error) { feedback.textContent = error.message; }
    finally { saving=false; bulk.disabled=false; }
  };

  feedback.textContent = 'Loading signed-in devices…';
  void refresh().then(ok => { if (ok && feedback.textContent === 'Loading signed-in devices…') feedback.textContent = ''; });
}
