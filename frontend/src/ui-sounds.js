// Quiet, synthesized UI cues. No media downloads, microphone access or third-party calls.
export const SOUND_PREFERENCE = 'ledgerline.ui-sounds.v1';
const softClick = [[0, 445, .052, .026, 'sine', 265]];
const cues = Object.freeze({
  click: softClick,
  toggleOn: [[0, 440, .061, .029, 'sine', 660]],
  toggleOff: [[0, 520, .061, .029, 'sine', 335]],
  select: [[0, 520, .049, .023, 'sine', 485]],
  planPrompt: [[0, 365, .045, .019, 'triangle', 210], [.07, 522, .13, .021, 'sine', 460]],
  success: [[0, 523.25, .15, .034], [.073, 783.99, .24, .03]],
  ticket: [[0, 345, .043, .014, 'triangle', 170], [.052, 378, .036, .012, 'triangle', 205],
    [.10, 480, .046, .013, 'triangle', 210], [.17, 659.25, .18, .027]],
  milestone: [[0, 523.25, .16, .031], [.077, 659.25, .18, .029], [.16, 880, .24, .029]],
});

export function soundsEnabled(storage) {
  try { return (storage ?? globalThis.localStorage).getItem(SOUND_PREFERENCE) === 'on'; }
  catch { return false; }
}

export function setSoundsEnabled(on, storage = globalThis.localStorage) {
  storage.setItem(SOUND_PREFERENCE, on ? 'on' : 'off');
  if (!on) stopUiSounds();
}

const button = 'button,[role="button"],[role="switch"],[role="tab"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],summary,input[type="button"],input[type="submit"],input[type="reset"],a.btn';
// Keep cue audio out of the microphone controls themselves.
const skip = '[disabled],:disabled,[aria-disabled="true"],[inert],[hidden],[data-ui-sound="off"],[data-coach-mic],[data-chat-control="mic"]';

export function controlCue(event) {
  if (!event.isTrusted) return null;
  const target = event.target;
  if (event.type === 'change') {
    if (target?.closest?.(skip)) return null;
    if (target?.matches?.('input[type="checkbox"]')) return target.checked ? 'toggleOn' : 'toggleOff';
    return target?.matches?.('select,input[type="radio"]') ? 'select' : null;
  }
  const control = target?.closest?.(button);
  if (!control || control.closest(skip) || target.closest('input[type="checkbox"],input[type="radio"],select')) return null;
  const state = control.getAttribute('aria-checked') ?? control.getAttribute('aria-pressed');
  if (state === 'true' || state === 'false') return state === 'true' ? 'toggleOff' : 'toggleOn';
  if (control.matches('[role="tab"],[role="menuitemradio"]')) return 'select';
  return 'click';
}

let context, master, pendingClick, lastAction = -Infinity, outcomeUntil = -Infinity, installed = false;
const activeOscillators = new Set();
export const supportsUiSounds = () => typeof (globalThis.AudioContext ?? globalThis.webkitAudioContext) === 'function';

function output() {
  if (!context || context.state === 'closed') {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    context = new Audio();
    master = context.createGain();
    master.connect(context.destination);
  }
  if (context.state === 'suspended' || context.state === 'interrupted') {
    return context.resume().then(() => context.state === 'running');
  }
  return Promise.resolve(context.state === 'running');
}

export function stopUiSounds() {
  pendingClick = null;
  for (const osc of activeOscillators) { try { osc.stop(); } catch { /* already stopped */ } }
  activeOscillators.clear();
  lastAction = outcomeUntil = -Infinity;
}

export async function playUiSound(kind) {
  if (!Object.hasOwn(cues, kind) || !soundsEnabled() || globalThis.document?.hidden || !supportsUiSounds()) return false;
  // Never auto-resume delayed outcomes after a reload or when a browser has suspended audio.
  if (globalThis.navigator?.userActivation?.isActive === false && context?.state !== 'running') return false;
  const action = ['click','toggleOn','toggleOff','select'].includes(kind);
  const now = performance.now();
  if (action && (now - lastAction < 60 || now < outcomeUntil)) return false;
  if (!action && now < outcomeUntil) return false;
  if (action) lastAction = now;
  else outcomeUntil = now + 360;
  try {
    if (!await output() || !soundsEnabled() || globalThis.document?.hidden) return false;
    const start = context.currentTime + .004;
    for (const [delay, hz, duration, volume, type = 'sine', endHz] of cues[kind]) {
      const t = start + delay;
      const osc = context.createOscillator(), envelope = context.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(hz, t);
      if (endHz) osc.frequency.exponentialRampToValueAtTime(endHz, t + duration);
      envelope.gain.setValueAtTime(.0001, t);
      envelope.gain.linearRampToValueAtTime(volume, t + .006);
      envelope.gain.exponentialRampToValueAtTime(.0001, t + duration);
      osc.connect(envelope); envelope.connect(master);
      activeOscillators.add(osc);
      osc.onended = () => { activeOscillators.delete(osc); osc.disconnect(); envelope.disconnect(); };
      osc.start(t); osc.stop(t + duration + .004);
    }
    return true;
  } catch { return false; }
}

export function initUiSounds() {
  if (installed || !supportsUiSounds()) return;
  installed = true;
  const unlock = (event) => {
    if (!event.isTrusted || !soundsEnabled() || document.hidden ||
        navigator.userActivation?.isActive === false || context?.state === 'running') return;
    try { output().catch(() => {}); } catch { /* unavailable audio is non-blocking */ }
  };
  for (const name of ['pointerup','keydown']) document.addEventListener(name, unlock, true);
  for (const name of ['click','change']) document.addEventListener(name, (event) => {
    if (!soundsEnabled()) return;
    unlock(event);
    const cue = controlCue(event);
    if (!cue) return;
    // Run after synchronous handlers so success or mute gets priority over the tap.
    const token = {};
    pendingClick = token;
    setTimeout(() => {
      if (pendingClick === token) void playUiSound(cue);
    }, 0);
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopUiSounds(); });
  window.addEventListener('storage', (event) => {
    if ((event.key === SOUND_PREFERENCE || event.key == null) && !soundsEnabled()) stopUiSounds();
  });
}

// Use fresh server results, not historical cards/toasts or successful HTTP reads.
const heard = new Set();
export function tradeSound(path, method, trade, data) {
  if (path !== '/api/trades' || method !== 'POST' || data?.saved !== true || trade?.importReceipt === true) return;
  return data.streak?.milestoneHaptic?.key ? 'milestone' : 'success';
}
export function playMilestoneSound(userId, key) {
  if (!userId || !key || !soundsEnabled() || globalThis.document?.hidden) return;
  const id = JSON.stringify([userId, key]);
  if (heard.has(id)) return;
  heard.add(id);
  if (heard.size > 100) heard.delete(heard.values().next().value);
  void playUiSound('milestone');
}
