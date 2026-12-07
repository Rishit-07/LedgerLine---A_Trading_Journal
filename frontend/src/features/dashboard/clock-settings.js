import { createClock, cityName } from './clock.js';
import './clock.css';

const DEFAULTS = { face: 'digital', hours: 12, seconds: true, places: [{ tz: 'local' }] };
const PREFERRED_ZONES = ['Asia/Kolkata', 'America/New_York', 'Europe/London', 'Asia/Tokyo', 'Asia/Dubai', 'UTC'];
function validZone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}
const zones = () => {
  let supported = [];
  try { supported = Intl.supportedValuesOf('timeZone'); } catch { /* Older browsers use the preferred zones. */ }
  // Some engines list older aliases (such as Asia/Calcutta) rather than the
  // newer name, and supportedValuesOf does not necessarily include UTC.
  return [...new Set([...PREFERRED_ZONES.filter(validZone), ...supported])];
};

export const clockSettingsMarkup = () => `<p>A live clock for your Dashboard. Choose how it looks and which places it shows.</p>
  <form class="ws-form ck-form" data-clock-form>
    <div class="account-rule"><label>Face<select name="face" class="n-in"><option value="digital">Digital, rectangular</option><option value="analog">Analog, circular</option></select></label>
      <label>Hours<select name="hours" class="n-in"><option value="12">12-hour</option><option value="24">24-hour</option></select></label>
      <label>Seconds<select name="seconds" class="n-in"><option value="true">Show</option><option value="false">Hide</option></select></label></div>
    <fieldset class="ck-places"><legend>Places (up to 4)</legend><div data-clock-places></div>
      <button class="btn btn-secondary" type="button" data-clock-add>Add a place</button></fieldset>
    <div class="ck-preview" data-clock-preview aria-label="Preview"></div>
    <p class="account-inline-status" role="status" data-clock-status></p>
    <div class="form-actions"><button class="btn btn-primary" type="submit">Save clock</button></div>
    <p class="account-inline-status">To show the clock, open Customise on your Dashboard and add Clock. You can move and resize it there.</p>
  </form>`;

export function bindClockSettings(root, request) {
  const form = root.querySelector('[data-clock-form]'); if (!form) return;
  const list = form.querySelector('[data-clock-places]'), preview = form.querySelector('[data-clock-preview]'), status = form.querySelector('[data-clock-status]');
  const all = zones();
  const option = (value, label) => { const o = document.createElement('option'); o.value = value; o.textContent = label; return o; };
  function addRow(tz) {
    const row = document.createElement('div'); row.className = 'ck-place';
    const select = document.createElement('select'); select.className = 'n-in'; select.setAttribute('aria-label', 'Place');
    select.append(option('local', 'This device'), ...all.map((z) => option(z, z.replaceAll('_', ' '))));
    if (tz !== 'local' && !all.includes(tz) && validZone(tz)) select.append(option(tz, tz.replaceAll('_', ' ')));
    select.value = [...select.options].some(o => o.value === tz) ? tz : 'local';
    select.addEventListener('change', draw);
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-ghost'; remove.textContent = 'Remove'; remove.setAttribute('aria-label', 'Remove this place');
    remove.addEventListener('click', () => {
      if (list.children.length <= 1) return;
      const neighbor = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      draw();
      neighbor?.querySelector('select')?.focus();
    });
    row.append(select, remove); list.append(row);
  }
  const current = () => ({
    face: form.face.value, hours: Number(form.hours.value), seconds: form.seconds.value === 'true',
    places: [...list.querySelectorAll('select')].map((s) => ({ tz: s.value })),
  });
  function draw() {
    const c = current(); form.querySelector('[data-clock-add]').disabled = c.places.length >= 4;
    for (const r of list.children) r.querySelector('button').hidden = list.children.length < 2;
    preview.replaceChildren(createClock(c, 'M'));
  }
  const fill = (c) => { form.face.value = c.face; form.hours.value = String(c.hours); form.seconds.value = String(c.seconds); list.replaceChildren(); c.places.forEach((p) => addRow(p.tz)); draw(); };
  for (const field of ['face', 'hours', 'seconds']) form[field].addEventListener('change', draw);
  form.querySelector('[data-clock-add]').addEventListener('click', () => {
    const used = new Set(current().places.map((p) => p.tz));
    const next = all.find((z) => !used.has(z));
    if (next && list.children.length < 4) {
      addRow(next);
      draw();
      list.lastElementChild?.querySelector('select')?.focus();
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault(); status.textContent = 'Saving…';
    const c = current();
    if (new Set(c.places.map((p) => p.tz)).size !== c.places.length) { status.textContent = 'Each place can only be added once.'; return; }
    try { fill(await request('/api/clock', 'PUT', c)); status.textContent = 'Clock saved.'; } catch (error) { status.textContent = error?.message || 'Your clock settings could not be saved.'; }
  });
  fill(DEFAULTS);
  request('/api/clock', 'GET').then(fill).catch(() => {});
}
export { cityName };
