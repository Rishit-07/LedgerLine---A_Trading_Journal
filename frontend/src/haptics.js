// Web vibration controls duration and rhythm, not the motor's amplitude.
export const HAPTIC_PREFERENCE = 'ledgerline.haptics.v1';
export const HAPTIC_PATTERNS = Object.freeze({
  hold: 18,
  planPrompt: Object.freeze([10, 20, 15]),
  scan: 60,
  scanWarning: Object.freeze([80, 60, 80]),
  tear: Object.freeze([8, 64, 8, 64, 8, 64, 8, 64, 8, 64, 16]),
  streak: Object.freeze([62, 46, 105]),
  badge: Object.freeze([72, 45, 75, 52, 115]),
  reward: Object.freeze([85, 45, 95, 52, 135]),
});
const ranked = ['streak', 'badge', 'reward'];
let pending, timer, playingUntil = 0;
const recent = new Map();

export function hapticsEnabled(storage) {
  try {
    const saved = (storage ?? globalThis.localStorage).getItem(HAPTIC_PREFERENCE);
    // The default applies only when the user has not set a preference.
    return saved === null || saved === 'on';
  }
  catch { return false; }
}

export function setHapticsEnabled(enabled, storage = globalThis.localStorage) {
  storage.setItem(HAPTIC_PREFERENCE, enabled ? 'on' : 'off');
  if (!enabled) stopHaptics();
}

export function stopHaptics() {
  clearTimeout(timer);
  pending = undefined;
  if (Date.now() >= playingUntil) return;
  playingUntil = 0;
  try { globalThis.navigator?.vibrate?.(0); } catch { /* unsupported */ }
}

export function playHaptic(kind, { device = globalThis.navigator, storage, visible = !globalThis.document?.hidden } = {}) {
  const pattern = Object.hasOwn(HAPTIC_PATTERNS, kind) ? HAPTIC_PATTERNS[kind] : null;
  if (!pattern || !visible || !hapticsEnabled(storage) || typeof device?.vibrate !== 'function' || device.userActivation?.hasBeenActive === false) return false;
  try {
    const ok = device.vibrate(pattern);
    if (ok) playingUntil = Date.now() + (typeof pattern === 'number' ? pattern : pattern.reduce((a, b) => a + b, 0));
    return ok;
  } catch { return false; }
}

// Listen only to new outcomes: no replay when someone opens their history.
// If one action unlocks several things, one pulse wins instead of stacking.
export function queueMilestone(uid, kind, key) {
  if (!uid || !key || !ranked.includes(kind) || !hapticsEnabled() || globalThis.document?.hidden) return;
  const identity = uid + ':' + kind + ':' + key;
  if (recent.has(identity)) return;
  recent.set(identity, true);
  if (recent.size > 100) recent.delete(recent.keys().next().value);
  if (pending && ranked.indexOf(pending) >= ranked.indexOf(kind)) return;
  pending = kind;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const next = pending;
    pending = undefined;
    if (next) playHaptic(next);
  }, 210);
}

export function responseHaptics(uid, path, method, body, data) {
  if (method === 'POST') {
    const e = data?.streak?.milestoneHaptic ?? data?.milestoneHaptic;
    if (e && (path === '/api/trades' || /^\/api\/streak\/(rest-day|review|journal\/(note|rules|review))$/.test(path))) {
      queueMilestone(uid, e.kind, e.key);
    }
    if (path === '/api/rewards' && body?.action === 'claim' && data?.claimed === true) {
      queueMilestone(uid, 'reward', 'claimed:' + body.id);
    }
  }
  if (method === 'GET' && path === '/api/rewards' && Array.isArray(data?.newlyUnlocked)) {
    for (const id of data.newlyUnlocked) queueMilestone(uid, 'reward', 'unlock:' + id);
  }
}
