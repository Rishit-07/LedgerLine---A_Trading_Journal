// Web vibration controls duration and rhythm, not the motor's amplitude.
export const HAPTIC_PREFERENCE = 'ledgerline.haptics.v1';
export const HAPTIC_PATTERNS = Object.freeze({
  hold: 18,
  tradeSaved: 34,
  importDone: Object.freeze([30, 35, 58]),
  challengeSent: Object.freeze([19, 28, 25]),
  challengeIncoming: Object.freeze([22, 65, 22]),
  challengeAccepted: Object.freeze([41, 40, 24]),
  challengeDone: Object.freeze([35, 42, 47, 45, 88]),
  cardReceived: Object.freeze([13, 33, 18, 33, 35]),
  eventCreated: Object.freeze([26, 52, 42, 52, 26]),
  eventEdited: Object.freeze([24, 46, 24]),
  sharedStreak: Object.freeze([33, 56, 76]),
  eventJoined: Object.freeze([48, 29, 31]),
  eventRequested: Object.freeze([15, 28, 42]),
  eventWaitlist: Object.freeze([16, 72, 26]),
  eventAccepted: Object.freeze([34, 27, 68]),
  paymentDone: Object.freeze([53, 78, 94]),
  planPrompt: Object.freeze([10, 20, 15]),
  scan: 60,
  scanWarning: Object.freeze([80, 60, 80]),
  tear: Object.freeze([8, 64, 8, 64, 8, 64, 8, 64, 8, 64, 16]),
  streak: Object.freeze([62, 46, 105]),
  badge: Object.freeze([72, 45, 75, 52, 115]),
  reward: Object.freeze([85, 45, 95, 52, 135]),
});
const ranked = ['tradeSaved', 'streak', 'badge', 'reward'];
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
    if (path === '/api/trades' && data?.saved === true && data.created !== false && body?.importReceipt !== true && !e?.key) {
      queueMilestone(uid, 'tradeSaved', String(body?.requestId ?? data.openedAt ?? Date.now()));
    }
    if (path === '/api/streak/battles' && data?.ok === true && data.id) playHaptic('challengeSent');
    if (data?.ok === true && ((path === '/api/streak/battles/respond' && body?.accept === true)
      || path === '/api/streak/friends/accept')) playHaptic('challengeAccepted');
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
