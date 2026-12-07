export const onboardingLimits = [
  ['risk', 'Risk per trade', [0.25, 0.5, 1, 1.5, 2], '%'],
  ['loss', 'Daily loss limit', [1, 2, 3, 4], 'R'],
  ['trades', 'Max trades per day', [2, 3, 5, 8, 10], ''],
];

const marketKeys = ['stocks', 'options', 'futures', 'forex', 'crypto'];
const ruleKeys = onboardingLimits.map(([key]) => key);
const defaults = { risk: 1, loss: 2, trades: 3 };
const validItems = (items, allowed) => Array.isArray(items)
  ? [...new Set(items.filter(value => allowed.includes(value)))] : [];
const validLimits = (values, fallback = defaults) => Object.fromEntries(
  onboardingLimits.map(([key, , choices]) => [key, choices.includes(values?.[key]) ? values[key] : fallback[key]]),
);
const draftKey = uid => 'ledgerline:onboarding-draft:' + uid;

export function onboardingState(raw, phoneVerified) {
  let step = [1, 2, 3, 4].includes(raw?.step) ? raw.step : 1;
  const displayName = typeof raw?.displayName === 'string' ? raw.displayName : '';
  const markets = validItems(raw?.markets, marketKeys);
  if (!displayName.trim() || raw?.requirePhoneOtp && !phoneVerified) step = 1;
  else if (step > 2 && !markets.length) step = 2;
  return {
    step,
    displayName,
    contactPhone: typeof raw?.contactPhone === 'string' ? raw.contactPhone : '',
    requirePhoneOtp: raw?.requirePhoneOtp === true,
    markets,
    values: validLimits(raw),
    hardRules: validItems(raw?.hardRules, ruleKeys),
  };
}

// Keep only unfinished market/rule selections in this browser. Identity,
// contact details and OTP data are never stored here. The server still
// determines the first incomplete step and what counts as saved.
export function onboardingDraft(step, change, server) {
  if (step === 2 && Array.isArray(change?.markets)) return { markets: validItems(change.markets, marketKeys) };
  if (step === 3 && change?.values && Array.isArray(change.hardRules)) {
    return { values: validLimits(change.values, server.values), hardRules: validItems(change.hardRules, ruleKeys) };
  }
  return {};
}

export function loadOnboardingDraft(storage, uid, server) {
  try {
    const draft = JSON.parse(storage.getItem(draftKey(uid)));
    if (draft?.step !== server.step) return {};
    return onboardingDraft(draft.step, draft, server);
  } catch { return {}; }
}

export function saveOnboardingDraft(storage, uid, step, change, server) {
  if (step !== server.step || (step !== 2 && step !== 3)) return;
  try { storage.setItem(draftKey(uid), JSON.stringify({ step, ...onboardingDraft(step, change, server) })); }
  catch { /* Storage is private, disabled or full; server checkpoints are still available. */ }
}

export function clearOnboardingDraft(storage, uid, step) {
  try {
    if (JSON.parse(storage.getItem(draftKey(uid)))?.step === step || step === 4) storage.removeItem(draftKey(uid));
  } catch { /* Storage is optional. */ }
}
