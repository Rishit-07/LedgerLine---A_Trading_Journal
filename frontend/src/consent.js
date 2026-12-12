// Preferences and first-party analytics are separate choices. Analytics does not use cookies or IDs.
import './consent.css';

const KEY = 'ledgerline-consent';
const VERSION = 1;
const OPTIONAL_KEYS = ['ledgerline-theme', 'lp-bot-pop'];
const OPTIONAL_PREFIXES = [];

const ANALYTICS_VERSION = 1;
let memoryChoice = null;

function read() {
  if (memoryChoice) return memoryChoice;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return saved?.v === VERSION && (saved.choice === 'all' || saved.choice === 'essential') ? saved : null;
  } catch { return null; }
}

export const getChoice = () => read()?.choice ?? null;
export const allowsPreferences = () => getChoice() === 'all';
// A previous choice to remember preferences is not permission for a new data use.
export const allowsAnalytics = () => {
  const analytics = read()?.analytics;
  return analytics?.version === ANALYTICS_VERSION && analytics.allowed === true;
};

/** Write an optional preference only when the visitor allowed it. Returns whether it was stored. */
export function remember(key, value) {
  if (!allowsPreferences()) return false;
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

function clearOptional() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (OPTIONAL_KEYS.includes(key) || OPTIONAL_PREFIXES.some((prefix) => key.startsWith(prefix))) localStorage.removeItem(key);
    }
  } catch { /* storage unavailable: nothing was stored */ }
}

function choose(choice, analytics = false) {
  const next = { v: VERSION, choice, at: new Date().toISOString().slice(0, 10), analytics: { version: ANALYTICS_VERSION, allowed: analytics } };
  try { localStorage.setItem(KEY, JSON.stringify(next)); memoryChoice = null; }
  catch { memoryChoice = { ...next, analytics: { version: ANALYTICS_VERSION, allowed: false } }; }
  if (choice !== 'all') clearOptional();
  else {
    const dark = document.documentElement.classList.contains('dark');
    remember('ledgerline-theme', dark ? 'dark' : 'light');
  }
  window.dispatchEvent(new CustomEvent('ledgerline-consent', { detail: choice }));
}

let banner = null;
let closingBanner = null;
let returnFocus = null;

function close() {
  const closing = banner;
  banner = null;
  if (!closing) return;
  const trigger = returnFocus;
  returnFocus = null;
  if (trigger?.isConnected && closing.contains(document.activeElement)) trigger.focus({ preventScroll: true });
  closing.inert = true;
  closing.classList.remove('is-open');
  closingBanner = closing;
  setTimeout(() => {
    closing.remove();
    if (closingBanner === closing) closingBanner = null;
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260);
}

export function openConsent({ focus = false, trigger = null } = {}) {
  if (trigger) returnFocus = trigger;
  if (banner) { if (focus) banner.querySelector('[data-ck-customize]')?.click(); return; }
  closingBanner?.remove();
  closingBanner = null;
  const current = getChoice();
  banner = document.createElement('section');
  banner.className = 'ck n-out is-open';
  banner.setAttribute('role', 'dialog');
  banner.setAttribute('aria-labelledby', 'ck-title');
  banner.setAttribute('aria-describedby', 'ck-body');

  const title = document.createElement('h2');
  title.id = 'ck-title';
  title.textContent = 'Your storage choice';
  const body = document.createElement('p');
  body.id = 'ck-body';
  body.append(
    'Essential storage keeps sign-in working. Preferences and anonymous page counts are optional. ',
  );
  const link = document.createElement('a');
  link.href = '/cookies';
  link.textContent = 'Read the Cookie Policy';
  body.append(link, '.');
  const makeChoice = (text, checked) => {
    const row = document.createElement('p');
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox'; input.checked = checked;
    label.append(input, ' ', text);
    row.append(label);
    return [row, input];
  };
  const [prefRow, prefs] = makeChoice('Remember theme and bot preferences between visits', current === 'all');
  const [analyticsRow, analytics] = makeChoice('Share anonymous page counts', allowsAnalytics());
  const analyticsNote = document.createElement('p');
  analyticsNote.id = 'ck-analytics-description';
  analyticsNote.textContent = 'Page counts help improve Ledgerline. They do not include account details, visitor IDs or full page URLs. No third party receives the counts.';
  analytics.setAttribute('aria-describedby', analyticsNote.id);

  const actions = document.createElement('div');
  actions.className = 'ck-actions';
  const essential = document.createElement('button');
  essential.type = 'button';
  essential.className = 'btn btn-secondary';
  essential.textContent = 'Essential only';
  const all = document.createElement('button');
  all.type = 'button';
  all.className = 'btn btn-primary';
  all.textContent = 'Save choices';
  essential.onclick = () => { choose('essential', false); close(); };
  all.onclick = () => { choose(prefs.checked ? 'all' : 'essential', analytics.checked); close(); };

  const options = document.createElement('div');
  options.id = 'ck-options';
  options.hidden = true;
  const preferencesNote = document.createElement('p');
  preferencesNote.textContent = 'Without saved preferences, a theme you choose stays in this tab for this visit.';
  options.append(prefRow, preferencesNote, analyticsRow, analyticsNote);

  const customize = document.createElement('button');
  customize.type = 'button';
  customize.className = 'btn btn-secondary';
  customize.dataset.ckCustomize = '';
  customize.textContent = 'Customize';
  customize.setAttribute('aria-expanded', 'false');
  customize.setAttribute('aria-controls', options.id);
  function openOptions(moveFocus = false) {
    options.hidden = false;
    all.hidden = false;
    customize.setAttribute('aria-expanded', 'true');
    customize.hidden = true;
    if (moveFocus) prefs.focus();
  }
  customize.onclick = () => openOptions(true);
  all.hidden = true;
  actions.replaceChildren(essential, customize, all);

  banner.append(title, body, options, actions);
  if (focus) openOptions();
  banner.addEventListener('keydown', (event) => { if (event.key === 'Escape' && current) close(); });
  document.body.append(banner);
  if (focus) all.focus();
}

let started = false;
export function initConsent() {
  if (started) return;
  started = true;
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest?.('[data-cookie-settings]');
    if (!trigger) return;
    event.preventDefault();
    openConsent({ focus: true, trigger });
  });
  // Render the first-visit choice with the page, not as a second paint after load.
  if (!read()) openConsent();
}
