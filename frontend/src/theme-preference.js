// A directly requested theme can follow same-tab navigation without saving it for later visits.
const KEY = 'ledgerline-theme';
const valid = value => value === 'dark' || value === 'light';

function read(env, storage) {
  try {
    const value = env[storage].getItem(KEY);
    return valid(value) ? value : null;
  } catch { return null; }
}

export function currentTheme(env = window) {
  return read(env, 'sessionStorage') ?? read(env, 'localStorage') ?? 'light';
}

export function setVisitTheme(dark, env = window) {
  try { env.sessionStorage.setItem(KEY, dark ? 'dark' : 'light'); } catch { /* storage unavailable */ }
}

export function clearVisitTheme(env = window) {
  try { env.sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

/** Synchronize saved preferences across open tabs without persisting an unsaved visit choice. */
export function bindSavedTheme(paint, env = window) {
  function onStorage(event) {
    if (event.key !== KEY || !valid(event.newValue) || event.storageArea !== env.localStorage) return;
    const theme = read(env, 'localStorage');
    if (!theme) return;
    const dark = theme === 'dark';
    setVisitTheme(dark, env);
    paint(dark);
  }
  env.addEventListener('storage', onStorage);
  return () => env.removeEventListener('storage', onStorage);
}
