import {PLAN_PROMPT_FEATURES,featureForMoment} from './plan-prompt-features.js';

const DAY = 86_400_000;
const PRO = new Set(['pro', 'mentor']);
const FREE_VARIANTS = Object.keys(PLAN_PROMPT_FEATURES);
const RENEWAL_KEY = /^renewal:\d+:[1-7]$/;

const time = value => value instanceof Date ? value.getTime()
  : typeof value === 'number' ? value
  : typeof value === 'string' && value.trim() ? Date.parse(value) : NaN;
const savedTime = value => Number.isFinite(value) && value >= 0 ? value : null;
const elapsed = (now, previous, days) => previous === null || now - previous >= days * DAY;
const sameLocalDay = (a, b) => {
  const first = new Date(a), second = new Date(b);
  return first.getFullYear() === second.getFullYear()
    && first.getMonth() === second.getMonth() && first.getDate() === second.getDate();
};

function readHistory(history) {
  return {
    lastShownAt: savedTime(history?.lastShownAt),
    free: {
      shownAt: savedTime(history?.free?.shownAt),
      variant: FREE_VARIANTS.includes(history?.free?.variant) ? history.free.variant : null,
    },
    renewal: Array.isArray(history?.renewal)
      ? history.renewal.filter(key => typeof key === 'string' && RENEWAL_KEY.test(key)).slice(-36)
      : [],
  };
}

export function selectPlanPrompt({
  plan, activeUntil, moment = 'dashboard', now = Date.now(), history,
  hasEnteredBefore = false, hasPriorActivity = false,
} = {}) {
  const tick = savedTime(time(now));
  if (tick === null) return null;
  const state = readHistory(history);
  if (plan === 'free') {
    if (!elapsed(tick, state.lastShownAt, 1) || (state.lastShownAt !== null && sameLocalDay(tick, state.lastShownAt))) return null;
    if (hasEnteredBefore !== true) return null;
    const milestone = Object.hasOwn(featureForMoment,moment);
    if (!milestone && (moment !== 'dashboard' || hasPriorActivity !== true || state.free.shownAt === null)) return null;
    if (!elapsed(tick, state.free.shownAt, milestone ? 14 : 28)) return null;
    const relevant=featureForMoment[moment];
    const variant=relevant?relevant
      : FREE_VARIANTS[(FREE_VARIANTS.indexOf(state.free.variant)+1)%FREE_VARIANTS.length];
    return { kind: 'free', variant, key: 'free:' + variant, daysLeft: null };
  }

  if (!PRO.has(plan) || moment !== 'dashboard') return null;
  const expiry = time(activeUntil);
  const remaining = expiry - tick;
  if (!Number.isFinite(remaining) || remaining <= 0 || remaining > 7 * DAY) return null;
  const daysLeft = Math.ceil(remaining / DAY);
  const checkpoint = daysLeft > 3 ? 7 : daysLeft > 1 ? 3 : 1;
  const key = 'renewal:' + expiry + ':' + daysLeft;
  if (state.renewal.includes(key) || (state.lastShownAt !== null && sameLocalDay(tick, state.lastShownAt))) return null;
  return { kind: 'renewal', variant: 'expiry-' + checkpoint, key, daysLeft };
}

export function rememberPlanPrompt(history, decision, now = Date.now()) {
  const state = readHistory(history);
  const tick = savedTime(time(now));
  if (tick === null) return state;
  if (decision?.kind === 'free' && FREE_VARIANTS.includes(decision.variant)) {
    return { ...state, lastShownAt: tick, free: { shownAt: tick, variant: decision.variant } };
  }
  if (decision?.kind === 'renewal' && typeof decision.key === 'string' && RENEWAL_KEY.test(decision.key)) {
    return { ...state, lastShownAt: tick, renewal: [...new Set([...state.renewal, decision.key])].slice(-36) };
  }
  return state;
}
